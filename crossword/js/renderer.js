// ── renderer.js ─────────────────────────────────────────────────────────────
// All DOM manipulation lives here. The Renderer receives instructions from
// game.js and updates the UI — it never mutates game state.

class Renderer {
    constructor(game) {
        this.game = game;
        this.els = {}; // cached DOM references
    }

    init() {
        const $ = id => document.getElementById(id);
        this.els = {
            sectionTopic:   $('section-topic'),
            sectionLoading: $('section-loading'),
            sectionGame:    $('section-game'),
            loadingSub:     $('loading-sub'),
            topicInput:     $('topic-input'),
            btnGenerate:    $('btn-generate'),
            btnDaily:       $('btn-daily'),
            btnCustom:      $('btn-custom'),
            btnStats:       $('btn-stats'),
            btnNewPuzzle:   $('btn-new-puzzle'),
            btnCheck:       $('btn-check'),
            btnHintLetter:  $('btn-hint-letter'),
            btnHintWord:    $('btn-hint-word'),
            btnReveal:      $('btn-reveal'),
            btnClear:       $('btn-clear'),
            diffBtns:       document.querySelectorAll('.diff-btn'),
            chips:          document.querySelectorAll('.chip'),
            puzzleTopic:    $('puzzle-topic'),
            puzzleBadge:    $('puzzle-badge'),
            timer:          $('timer'),
            grid:           $('crossword-grid'),
            cluesAcross:    $('clues-across'),
            cluesDown:      $('clues-down'),
            mobileKeyboard: $('mobile-keyboard'),
            captureInput:   $('capture-input'),
            modalWin:       $('modal-win'),
            winTime:        $('win-time'),
            winHints:       $('win-hints'),
            winWords:       $('win-words'),
            btnShare:       $('btn-share'),
            btnPlayAgain:   $('btn-play-again'),
            modalStats:     $('modal-stats'),
            statWins:       $('stat-wins'),
            statStreak:     $('stat-streak'),
            statBest:       $('stat-best'),
            statAvgTime:    $('stat-avg-time'),
            btnCloseStats:  $('btn-close-stats'),
            toast:          $('toast'),
        };

        // Show/hide mobile keyboard based on device type
        if (this.isTouchDevice()) {
            this.els.mobileKeyboard.classList.remove('hidden');
        }
    }

    isTouchDevice() {
        return window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    }

    // ── Section visibility ─────────────────────────────────────────────────

    showSection(name) {
        this.els.sectionTopic.classList.toggle('hidden', name !== 'topic');
        this.els.sectionLoading.classList.toggle('hidden', name !== 'loading');
        this.els.sectionGame.classList.toggle('hidden', name !== 'game');
    }

    setLoadingMessage(msg) {
        if (this.els.loadingSub) this.els.loadingSub.textContent = msg;
    }

    // ── Mode buttons ───────────────────────────────────────────────────────

    setActiveMode(mode) {
        this.els.btnDaily.classList.toggle('active', mode === 'daily');
        this.els.btnCustom.classList.toggle('active', mode === 'custom');
        const isDaily = mode === 'daily';
        document.getElementById('topic-heading').textContent = isDaily ? "Today's Puzzle" : 'Create a Puzzle';
        document.getElementById('topic-subheading').textContent = isDaily
            ? 'A new topic every day — same puzzle for everyone'
            : 'Enter any topic and get a custom crossword in seconds';
        document.getElementById('chip-row').classList.toggle('hidden', isDaily);
        document.getElementById('topic-input-row').classList.toggle('hidden', isDaily);
        document.getElementById('difficulty-row').classList.toggle('hidden', isDaily);
    }

    // ── Difficulty buttons ─────────────────────────────────────────────────

    setActiveDifficulty(difficulty) {
        this.els.diffBtns.forEach(btn => {
            btn.classList.toggle('active', btn.dataset.difficulty === difficulty);
        });
    }

    // ── Grid rendering ─────────────────────────────────────────────────────

    renderGrid(puzzle) {
        const { grid, width, height, numberGrid } = puzzle;
        const el = this.els.grid;
        el.innerHTML = '';

        // Compute cell size: fit within 420px, clamp 32–48px
        // Subtract gap pixels (1px between each cell) before dividing
        const maxPx = Math.min(420, window.innerWidth - 32);
        const dim = Math.max(width, height);
        const rawSize = Math.floor((maxPx - (dim - 1)) / dim);
        const cellSize = Math.max(32, Math.min(48, rawSize));

        el.style.gridTemplateColumns = `repeat(${width}, ${cellSize}px)`;
        el.style.gridTemplateRows = `repeat(${height}, ${cellSize}px)`;
        el.style.setProperty('--cell-size', `${cellSize}px`);
        el.style.setProperty('--num-size', `${Math.max(9, Math.floor(cellSize * 0.28))}px`);
        el.style.setProperty('--letter-size', `${Math.max(14, Math.floor(cellSize * 0.52))}px`);

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const cell = document.createElement('div');
                cell.className = 'cell';
                cell.dataset.x = x;
                cell.dataset.y = y;

                if (grid[y][x] === null) {
                    cell.classList.add('blocked');
                } else {
                    cell.dataset.answer = grid[y][x];

                    const num = numberGrid[y][x];
                    if (num > 0) {
                        const numEl = document.createElement('span');
                        numEl.className = 'cell-num';
                        numEl.textContent = num;
                        cell.appendChild(numEl);
                    }

                    const letterEl = document.createElement('span');
                    letterEl.className = 'cell-letter';
                    cell.appendChild(letterEl);

                    cell.addEventListener('click', () => this.game.onCellClick(x, y));
                }

                el.appendChild(cell);
            }
        }
    }

    // ── Cell state updates ─────────────────────────────────────────────────

    setCellLetter(x, y, letter) {
        const cell = this.getCell(x, y);
        if (!cell) return;
        const letterEl = cell.querySelector('.cell-letter');
        if (letterEl) letterEl.textContent = letter;
    }

    setCellState(x, y, state) {
        // state: '' | 'active' | 'highlighted' | 'correct' | 'incorrect' | 'revealed'
        const cell = this.getCell(x, y);
        if (!cell) return;
        cell.classList.remove('active', 'highlighted', 'correct', 'incorrect', 'revealed');
        if (state) cell.classList.add(state);
    }

    highlightWord(acrossClue, downClue, selectedX, selectedY, direction) {
        // Clear all highlights first
        this.els.grid.querySelectorAll('.cell').forEach(c => {
            c.classList.remove('active', 'highlighted');
        });
        document.querySelectorAll('.clue-item').forEach(c => c.classList.remove('active'));

        const activeClue = direction === 'across' ? acrossClue : downClue;
        if (!activeClue) return;

        // Highlight word cells
        for (let i = 0; i < activeClue.length; i++) {
            const cx = direction === 'across' ? activeClue.x + i : activeClue.x;
            const cy = direction === 'down' ? activeClue.y + i : activeClue.y;
            this.setCellState(cx, cy, 'highlighted');
        }

        // Active cell on top
        this.setCellState(selectedX, selectedY, 'active');

        // Highlight the corresponding clue item
        const clueEl = document.querySelector(
            `.clue-item[data-number="${activeClue.number}"][data-direction="${direction}"]`
        );
        if (clueEl) {
            clueEl.classList.add('active');
            clueEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    markWordResult(clue, direction, result) {
        // result: 'correct' | 'incorrect' | ''
        for (let i = 0; i < clue.length; i++) {
            const cx = direction === 'across' ? clue.x + i : clue.x;
            const cy = direction === 'down' ? clue.y + i : clue.y;
            const cell = this.getCell(cx, cy);
            if (!cell) continue;
            cell.classList.remove('correct', 'incorrect');
            if (result) cell.classList.add(result);
        }

        const clueEl = document.querySelector(
            `.clue-item[data-number="${clue.number}"][data-direction="${direction}"]`
        );
        if (clueEl) {
            clueEl.classList.remove('correct', 'incorrect');
            const statusEl = clueEl.querySelector('.clue-status');
            if (result === 'correct') {
                clueEl.classList.add('correct');
                if (statusEl) statusEl.textContent = '✓';
            } else if (result === 'incorrect') {
                clueEl.classList.add('incorrect');
                if (statusEl) statusEl.textContent = '✗';
            } else {
                if (statusEl) statusEl.textContent = '';
            }
        }
    }

    // ── Clue panels ────────────────────────────────────────────────────────

    renderClues(puzzle) {
        this.els.cluesAcross.innerHTML = '';
        this.els.cluesDown.innerHTML = '';

        puzzle.acrossClues.forEach(clue => {
            this.els.cluesAcross.appendChild(this._makeClueItem(clue, 'across'));
        });
        puzzle.downClues.forEach(clue => {
            this.els.cluesDown.appendChild(this._makeClueItem(clue, 'down'));
        });
    }

    _makeClueItem(clue, direction) {
        const li = document.createElement('li');
        li.className = 'clue-item';
        li.dataset.number = clue.number;
        li.dataset.direction = direction;

        const numSpan = document.createElement('span');
        numSpan.className = 'clue-num';
        numSpan.textContent = clue.number + '.';

        const textSpan = document.createElement('span');
        textSpan.className = 'clue-text';
        textSpan.textContent = ' ' + clue.clue;

        const statusSpan = document.createElement('span');
        statusSpan.className = 'clue-status';

        li.append(numSpan, textSpan, statusSpan);
        li.addEventListener('click', () => this.game.onClueClick(clue, direction));
        return li;
    }

    // ── Puzzle info bar ────────────────────────────────────────────────────

    setPuzzleInfo(topic, difficulty) {
        this.els.puzzleTopic.textContent = topic;
        this.els.puzzleBadge.textContent = difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
        this.els.puzzleBadge.className = `puzzle-badge ${difficulty}`;
    }

    setTimer(text) {
        this.els.timer.textContent = text;
    }

    // ── Win modal ──────────────────────────────────────────────────────────

    showWinModal(time, hintsUsed, wordCount) {
        this.els.winTime.textContent = time;
        this.els.winHints.textContent = hintsUsed;
        this.els.winWords.textContent = wordCount;
        this.els.modalWin.classList.remove('hidden');
    }

    hideWinModal() {
        this.els.modalWin.classList.add('hidden');
    }

    // ── Stats modal ────────────────────────────────────────────────────────

    showStatsModal(stats) {
        const avg = stats.wins > 0
            ? formatTime(Math.round(stats.totalTimeSeconds / stats.wins))
            : '—';
        this.els.statWins.textContent = stats.wins;
        this.els.statStreak.textContent = stats.currentStreak;
        this.els.statBest.textContent = stats.bestStreak;
        this.els.statAvgTime.textContent = avg;
        this.els.modalStats.classList.remove('hidden');
    }

    hideStatsModal() {
        this.els.modalStats.classList.add('hidden');
    }

    // ── Toast notifications ────────────────────────────────────────────────

    showToast(msg, type = '') {
        const el = this.els.toast;
        el.textContent = msg;
        el.className = `toast${type ? ' ' + type : ''}`;
        el.classList.remove('hidden');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
    }

    // ── Hint button state ──────────────────────────────────────────────────

    updateHintButtons(hintsRemaining) {
        const disabled = hintsRemaining <= 0;
        this.els.btnHintLetter.disabled = disabled;
        this.els.btnHintWord.disabled = disabled;
        const label = disabled ? ' (0)' : ` (${hintsRemaining})`;
        this.els.btnHintLetter.textContent = 'Letter' + label;
        this.els.btnHintWord.textContent = 'Word' + label;
    }

    // ── Helpers ────────────────────────────────────────────────────────────

    getCell(x, y) {
        return this.els.grid.querySelector(`.cell[data-x="${x}"][data-y="${y}"]`);
    }

    focusCaptureInput() {
        if (!this.isTouchDevice()) {
            this.els.captureInput.focus();
        }
    }
}

function formatTime(totalSeconds) {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
}

window.Renderer = Renderer;
window.formatTime = formatTime;
