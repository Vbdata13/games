// ── game.js ─────────────────────────────────────────────────────────────────
// Game state machine + all logic. Never touches the DOM directly — delegates
// all rendering to this.renderer.

// Daily puzzle topics — cycles by day
const DAILY_TOPICS = [
    'The Solar System', 'Classic Rock Music', 'Harry Potter', 'NBA Basketball',
    'World Geography', 'Greek Mythology', 'World War II', 'Taylor Swift',
    'Cooking and Food', 'Marvel Superheroes', 'The Ocean', 'Shakespeare',
    'Formula 1 Racing', 'The Olympics', 'Jazz Music', 'Ancient Egypt',
    'Video Games', 'The Amazon Rainforest', 'Broadway Musicals', 'Astronomy',
    'Italian Cuisine', 'The Cold War', 'Tennis', 'Classic Literature',
    'The Human Body', 'Dinosaurs', 'Art History', 'Climate and Weather',
    'Chess', 'The Renaissance'
];

function getDailyTopic() {
    const start = new Date('2026-01-01');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dayIndex = Math.floor((today - start) / 86400000);
    return DAILY_TOPICS[((dayIndex % DAILY_TOPICS.length) + DAILY_TOPICS.length) % DAILY_TOPICS.length];
}

const MAX_HINTS = 5;

class CrosswordGame {
    constructor() {
        // ── State ──
        this.state = 'idle'; // 'idle' | 'loading' | 'playing' | 'complete'
        this.puzzle = null;
        this.topic = '';
        this.difficulty = 'medium';
        this.mode = 'custom'; // 'daily' | 'custom'

        // "x,y" -> letter typed by user
        this.userGrid = new Map();
        // Set of "x,y" cells revealed by hints (cannot be cleared)
        this.revealedCells = new Set();

        // Selection
        this.selectedX = null;
        this.selectedY = null;
        this.direction = 'across';

        // Timer
        this.startTime = null;
        this.elapsedSeconds = 0;
        this.timerInterval = null;

        // Hints
        this.hintsRemaining = MAX_HINTS;
        this.hintsUsed = 0;

        this.renderer = new Renderer(this);
        this.renderer.init();
        this._bindEvents();

        Storage.pruneOldSaves();

        // Pre-warm: silently generate the daily puzzle in the background
        // so the first play is instant, and the serverless function is warm for all requests
        this._cache = new Map();
        this._prewarm();
    }

    // ── Pre-warm ───────────────────────────────────────────────────────────

    async _prewarm() {
        const topic = getDailyTopic();
        const difficulty = 'medium';
        const key = `${topic.toLowerCase()}|${difficulty}`;
        if (this._cache.has(key)) return;
        try {
            const data = await this._callAPI(topic, difficulty);
            const n = data.words.length;
            const maxGrid = n <= 7 ? 9 : n <= 10 ? 11 : 15;
            const result = new Placer(data.words, maxGrid).run();
            if (result && result.placed.length >= 5) {
                this._cache.set(key, buildPuzzleData(result.placed));
            }
        } catch (_) {
            // silently fail — pre-warm is best-effort
        }
    }

    // ── Event binding ──────────────────────────────────────────────────────

    _bindEvents() {
        const r = this.renderer.els;

        // Logo — go home from anywhere
        document.getElementById('home-link').addEventListener('click', e => {
            e.preventDefault();
            this.showTopicScreen();
        });

        // Mode toggle
        r.btnDaily.addEventListener('click', () => this.setMode('daily'));
        r.btnCustom.addEventListener('click', () => this.setMode('custom'));

        // Generate
        r.btnGenerate.addEventListener('click', () => this._startGenerate());
        r.topicInput.addEventListener('keypress', e => {
            if (e.key === 'Enter') this._startGenerate();
        });

        // Difficulty
        r.diffBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                this.difficulty = btn.dataset.difficulty;
                this.renderer.setActiveDifficulty(this.difficulty);
            });
        });

        // Topic chips
        r.chips.forEach(chip => {
            chip.addEventListener('click', () => {
                r.topicInput.value = chip.dataset.topic;
                this._startGenerate();
            });
        });

        // Game controls
        r.btnNewPuzzle.addEventListener('click', () => this.showTopicScreen());
        r.btnCheck.addEventListener('click', () => this.checkAnswers());
        r.btnHintLetter.addEventListener('click', () => this.useHint('letter'));
        r.btnHintWord.addEventListener('click', () => this.useHint('word'));
        r.btnReveal.addEventListener('click', () => this.revealAll());
        r.btnClear.addEventListener('click', () => this.clearGrid());

        // Win modal
        r.btnShare.addEventListener('click', () => this.shareResult());
        r.btnPlayAgain.addEventListener('click', () => {
            this.renderer.hideWinModal();
            this.showTopicScreen();
        });

        // Stats modal
        r.btnStats.addEventListener('click', () => {
            this.renderer.showStatsModal(Storage.getStats());
        });
        r.btnCloseStats.addEventListener('click', () => this.renderer.hideStatsModal());

        // Close modals on overlay click
        document.getElementById('modal-win').addEventListener('click', e => {
            if (e.target === e.currentTarget) this.renderer.hideWinModal();
        });
        document.getElementById('modal-stats').addEventListener('click', e => {
            if (e.target === e.currentTarget) this.renderer.hideStatsModal();
        });

        // Keyboard — capture input (desktop)
        const capture = r.captureInput;
        capture.addEventListener('keydown', e => this._handleKeyDown(e));
        // Prevent capture input from accumulating text
        capture.addEventListener('input', () => { capture.value = ''; });

        // Mobile keyboard
        document.getElementById('mobile-keyboard').addEventListener('click', e => {
            const key = e.target.closest('[data-key]');
            if (key) this._handleMobileKey(key.dataset.key);
        });
    }

    // ── Mode ───────────────────────────────────────────────────────────────

    setMode(mode) {
        this.mode = mode;
        this.renderer.setActiveMode(mode);
        if (mode === 'daily') {
            this._startGenerate();
        }
    }

    // ── Generate ───────────────────────────────────────────────────────────

    _startGenerate() {
        const topic = this.mode === 'daily'
            ? getDailyTopic()
            : this.renderer.els.topicInput.value.trim();

        if (!topic) {
            this.renderer.els.topicInput.focus();
            return;
        }
        this.generatePuzzle(topic, this.difficulty);
    }

    async generatePuzzle(topic, difficulty) {
        this.topic = topic;
        this.difficulty = difficulty;

        // Use pre-warmed puzzle if available (instant — no loading screen needed)
        const cacheKey = `${topic.toLowerCase()}|${difficulty}`;
        const cached = this._cache.get(cacheKey);
        if (cached) {
            this._cache.delete(cacheKey);
            this.puzzle = cached;
            this._startGame();
            this._prewarm(); // pre-warm again for next time
            return;
        }

        this.state = 'loading';
        this.renderer.showSection('loading');
        this.renderer.setLoadingMessage('Asking Claude for words and clues...');

        try {
            const data = await this._callAPI(topic, difficulty);

            this.renderer.setLoadingMessage('Building crossword layout...');
            // Size grid to word count — prevents sprawling sparse layouts
            const n = data.words.length;
            const maxGrid = n <= 7 ? 9 : n <= 10 ? 11 : 15;
            const result = new Placer(data.words, maxGrid).run();

            if (!result || result.placed.length < 5) {
                throw new Error('Could not build a valid crossword layout. Try a different topic.');
            }

            this.puzzle = buildPuzzleData(result.placed);
            this._startGame();

        } catch (err) {
            this.state = 'idle';
            this.renderer.showSection('topic');
            this.renderer.showToast(err.message || 'Failed to generate puzzle. Please try again.', 'error');
        }
    }

    async _callAPI(topic, difficulty) {
        const res = await fetch('/api/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ topic, difficulty })
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || `Server error ${res.status}`);
        }
        return res.json();
    }

    // ── Game start ─────────────────────────────────────────────────────────

    _startGame() {
        this.userGrid.clear();
        this.revealedCells.clear();
        this.hintsRemaining = MAX_HINTS;
        this.hintsUsed = 0;
        this.selectedX = null;
        this.selectedY = null;
        this.direction = 'across';

        this.renderer.setPuzzleInfo(this.topic, this.difficulty);
        this.renderer.renderGrid(this.puzzle);
        this.renderer.renderClues(this.puzzle);
        this.renderer.updateHintButtons(this.hintsRemaining);
        this.renderer.showSection('game');

        // Try to restore progress
        const saved = Storage.loadProgress(this._progressKey());
        if (saved && saved.userGrid) {
            const entries = Object.entries(saved.userGrid);
            entries.forEach(([key, letter]) => {
                this.userGrid.set(key, letter);
                const [x, y] = key.split(',').map(Number);
                this.renderer.setCellLetter(x, y, letter);
            });
            if (saved.revealedCells) {
                saved.revealedCells.forEach(key => {
                    this.revealedCells.add(key);
                    const [x, y] = key.split(',').map(Number);
                    this.renderer.setCellState(x, y, 'revealed');
                });
            }
            this.elapsedSeconds = saved.elapsedSeconds || 0;
            this.hintsRemaining = saved.hintsRemaining ?? MAX_HINTS;
            this.hintsUsed = saved.hintsUsed ?? 0;
            this.renderer.updateHintButtons(this.hintsRemaining);
            this.renderer.showToast('Progress restored!');
        } else {
            this.elapsedSeconds = 0;
        }

        this._startTimer();
        this.state = 'playing';

        // Auto-select first cell
        if (this.puzzle.acrossClues.length > 0) {
            const first = this.puzzle.acrossClues[0];
            this.selectCell(first.x, first.y, 'across');
        }

        // Re-check any completed words from restored progress
        if (saved) {
            this._revalidateAll();
        }
    }

    _progressKey() {
        if (this.mode === 'daily') return Storage.getDailyKey();
        return `custom_${this.topic.toLowerCase().replace(/\s+/g, '_')}_${this.difficulty}`;
    }

    showTopicScreen() {
        this._stopTimer();
        this.state = 'idle';
        this.renderer.showSection('topic');
        this.renderer.hideWinModal();
        this.renderer.els.topicInput.value = '';
        if (this.mode !== 'daily') {
            this.renderer.els.topicInput.focus();
        }
    }

    // ── Cell interaction ───────────────────────────────────────────────────

    onCellClick(x, y) {
        if (this.state !== 'playing') return;

        if (this.selectedX === x && this.selectedY === y) {
            // Same cell — toggle direction
            this._toggleDirection();
        } else {
            // Pick a direction that makes sense for this cell
            const canAcross = !!this._findClue(x, y, 'across');
            const canDown = !!this._findClue(x, y, 'down');
            if (!canAcross && canDown) this.direction = 'down';
            else if (canAcross && !canDown) this.direction = 'across';
            this.selectCell(x, y, this.direction);
        }

        this.renderer.focusCaptureInput();
    }

    onClueClick(clue, direction) {
        if (this.state !== 'playing') return;
        this.direction = direction;
        this.selectCell(clue.x, clue.y, direction);
        this.renderer.focusCaptureInput();
    }

    selectCell(x, y, direction) {
        this.selectedX = x;
        this.selectedY = y;
        if (direction) this.direction = direction;

        const acrossClue = this._findClue(x, y, 'across');
        const downClue = this._findClue(x, y, 'down');

        // If the selected direction has no clue, flip
        if (this.direction === 'across' && !acrossClue && downClue) this.direction = 'down';
        if (this.direction === 'down' && !downClue && acrossClue) this.direction = 'across';

        this.renderer.highlightWord(acrossClue, downClue, x, y, this.direction);
    }

    _toggleDirection() {
        const newDir = this.direction === 'across' ? 'down' : 'across';
        const clueInNewDir = this._findClue(this.selectedX, this.selectedY, newDir);
        if (clueInNewDir) {
            this.direction = newDir;
            this.selectCell(this.selectedX, this.selectedY, this.direction);
        }
    }

    // ── Keyboard handling ──────────────────────────────────────────────────

    _handleKeyDown(e) {
        if (this.state !== 'playing' || this.selectedX === null) return;

        if (e.key.length === 1 && /^[a-zA-Z]$/.test(e.key)) {
            e.preventDefault();
            this._typeKey(e.key.toUpperCase());
        } else if (e.key === 'Backspace') {
            e.preventDefault();
            this._backspace();
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            this._moveArrow(1, 0, 'across');
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            this._moveArrow(-1, 0, 'across');
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            this._moveArrow(0, 1, 'down');
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            this._moveArrow(0, -1, 'down');
        } else if (e.key === 'Tab') {
            e.preventDefault();
            this._tabToNextWord(e.shiftKey);
        }
    }

    _handleMobileKey(key) {
        if (this.state !== 'playing') return;
        if (key === 'BACK') this._backspace();
        else if (key === 'TOGGLE') this._toggleDirection();
        else if (/^[A-Z]$/.test(key)) this._typeKey(key);
    }

    _typeKey(letter) {
        const { selectedX: x, selectedY: y } = this;
        const key = `${x},${y}`;
        if (this.revealedCells.has(key)) {
            // Revealed cells are locked — just advance
            this._advanceCell();
            return;
        }
        this.userGrid.set(key, letter);
        this.renderer.setCellLetter(x, y, letter);
        // Remove any lingering check state
        const cell = this.renderer.getCell(x, y);
        if (cell) cell.classList.remove('correct', 'incorrect');

        this._checkWordCompletion(x, y);
        this._advanceCell();
        this._saveProgress();
        this._checkPuzzleComplete();
    }

    _backspace() {
        const { selectedX: x, selectedY: y } = this;
        const key = `${x},${y}`;

        if (this.revealedCells.has(key)) {
            this._retreatCell();
            return;
        }

        if (this.userGrid.has(key) && this.userGrid.get(key)) {
            // Clear current cell
            this.userGrid.delete(key);
            this.renderer.setCellLetter(x, y, '');
            const cell = this.renderer.getCell(x, y);
            if (cell) cell.classList.remove('correct', 'incorrect');
            this._checkWordCompletion(x, y);
        } else {
            // Move back and clear previous
            this._retreatCell();
            const prevKey = `${this.selectedX},${this.selectedY}`;
            if (!this.revealedCells.has(prevKey)) {
                this.userGrid.delete(prevKey);
                this.renderer.setCellLetter(this.selectedX, this.selectedY, '');
                const cell = this.renderer.getCell(this.selectedX, this.selectedY);
                if (cell) cell.classList.remove('correct', 'incorrect');
                this._checkWordCompletion(this.selectedX, this.selectedY);
            }
        }
        this._saveProgress();
    }

    _advanceCell() {
        const clue = this._findClue(this.selectedX, this.selectedY, this.direction);
        if (!clue) return;

        const dx = this.direction === 'across' ? 1 : 0;
        const dy = this.direction === 'down' ? 1 : 0;
        const nx = this.selectedX + dx;
        const ny = this.selectedY + dy;

        // Check if next cell is still within this word
        const inWord = this.direction === 'across'
            ? ny === clue.y && nx >= clue.x && nx < clue.x + clue.length
            : nx === clue.x && ny >= clue.y && ny < clue.y + clue.length;

        if (inWord && this.puzzle.grid[ny]?.[nx] !== null) {
            this.selectCell(nx, ny, this.direction);
        } else {
            // End of word — jump to next incomplete word
            this._jumpToNextIncomplete();
        }
    }

    _retreatCell() {
        const clue = this._findClue(this.selectedX, this.selectedY, this.direction);
        if (!clue) return;

        const dx = this.direction === 'across' ? -1 : 0;
        const dy = this.direction === 'down' ? -1 : 0;
        const nx = this.selectedX + dx;
        const ny = this.selectedY + dy;

        const inWord = this.direction === 'across'
            ? ny === clue.y && nx >= clue.x && nx < clue.x + clue.length
            : nx === clue.x && ny >= clue.y && ny < clue.y + clue.length;

        if (inWord && this.puzzle.grid[ny]?.[nx] !== null) {
            this.selectCell(nx, ny, this.direction);
        }
    }

    _moveArrow(dx, dy, preferDir) {
        this.direction = preferDir;
        const nx = this.selectedX + dx;
        const ny = this.selectedY + dy;
        if (
            ny >= 0 && ny < this.puzzle.height &&
            nx >= 0 && nx < this.puzzle.width &&
            this.puzzle.grid[ny]?.[nx] !== null
        ) {
            this.selectCell(nx, ny, this.direction);
        }
    }

    _tabToNextWord(reverse = false) {
        const allClues = [
            ...this.puzzle.acrossClues.map(c => ({ ...c, direction: 'across' })),
            ...this.puzzle.downClues.map(c => ({ ...c, direction: 'down' }))
        ];

        const currentClue = this._findClue(this.selectedX, this.selectedY, this.direction);
        let idx = currentClue
            ? allClues.findIndex(c => c.number === currentClue.number && c.direction === this.direction)
            : 0;

        const step = reverse ? -1 : 1;
        for (let i = 1; i <= allClues.length; i++) {
            const next = allClues[(idx + step * i + allClues.length * 2) % allClues.length];
            if (!this._isWordComplete(next, next.direction)) {
                this.direction = next.direction;
                this.selectCell(next.x, next.y, next.direction);
                return;
            }
        }
        // All complete — just move to next
        const next = allClues[(idx + step + allClues.length) % allClues.length];
        this.direction = next.direction;
        this.selectCell(next.x, next.y, next.direction);
    }

    _jumpToNextIncomplete() {
        const allClues = [
            ...this.puzzle.acrossClues.map(c => ({ ...c, direction: 'across' })),
            ...this.puzzle.downClues.map(c => ({ ...c, direction: 'down' }))
        ];
        const currentClue = this._findClue(this.selectedX, this.selectedY, this.direction);
        const idx = currentClue
            ? allClues.findIndex(c => c.number === currentClue.number && c.direction === this.direction)
            : 0;
        for (let i = 1; i <= allClues.length; i++) {
            const next = allClues[(idx + i) % allClues.length];
            if (!this._isWordComplete(next, next.direction)) {
                this.direction = next.direction;
                this.selectCell(next.x, next.y, next.direction);
                return;
            }
        }
    }

    // ── Hints ──────────────────────────────────────────────────────────────

    useHint(type) {
        if (this.hintsRemaining <= 0 || !this.puzzle || this.selectedX === null) return;

        if (type === 'letter') {
            this._revealCell(this.selectedX, this.selectedY);
            this.hintsRemaining--;
            this.hintsUsed++;
        } else if (type === 'word') {
            const clue = this._findClue(this.selectedX, this.selectedY, this.direction);
            if (!clue) return;
            let cost = 0;
            for (let i = 0; i < clue.length; i++) {
                const cx = this.direction === 'across' ? clue.x + i : clue.x;
                const cy = this.direction === 'down' ? clue.y + i : clue.y;
                if (!this.revealedCells.has(`${cx},${cy}`)) cost++;
            }
            if (this.hintsRemaining < Math.min(cost, 2)) {
                this.renderer.showToast('Not enough hints remaining.', 'error');
                return;
            }
            for (let i = 0; i < clue.length; i++) {
                const cx = this.direction === 'across' ? clue.x + i : clue.x;
                const cy = this.direction === 'down' ? clue.y + i : clue.y;
                this._revealCell(cx, cy);
            }
            const spent = Math.min(cost, 2);
            this.hintsRemaining -= spent;
            this.hintsUsed += spent;
        }

        this.renderer.updateHintButtons(this.hintsRemaining);
        this._saveProgress();
        this._checkPuzzleComplete();
    }

    _revealCell(x, y) {
        const key = `${x},${y}`;
        const answer = this.puzzle.grid[y]?.[x];
        if (!answer) return;
        this.userGrid.set(key, answer);
        this.revealedCells.add(key);
        this.renderer.setCellLetter(x, y, answer);
        this.renderer.setCellState(x, y, 'revealed');
        this._checkWordCompletion(x, y);
    }

    // ── Validation ─────────────────────────────────────────────────────────

    checkAnswers() {
        if (!this.puzzle) return;
        const allClues = [
            ...this.puzzle.acrossClues.map(c => ({ ...c, direction: 'across' })),
            ...this.puzzle.downClues.map(c => ({ ...c, direction: 'down' }))
        ];

        let anyInput = false;
        allClues.forEach(clue => {
            const { word: userWord, complete } = this._readWord(clue, clue.direction);
            if (complete) {
                anyInput = true;
                const correct = userWord === clue.answer;
                this.renderer.markWordResult(clue, clue.direction, correct ? 'correct' : 'incorrect');
            }
        });

        if (!anyInput) {
            this.renderer.showToast('Fill in some letters first.', 'error');
            return;
        }

        const allCorrect = allClues.every(c => {
            const { word, complete } = this._readWord(c, c.direction);
            return complete && word === c.answer;
        });

        if (allCorrect) {
            this._onComplete();
        } else {
            this.renderer.showToast('Some answers are wrong. Keep going!', 'error');
            setTimeout(() => {
                allClues.forEach(c => this.renderer.markWordResult(c, c.direction, ''));
                this._revalidateAll();
            }, 1800);
        }
    }

    _checkWordCompletion(x, y) {
        const allClues = [
            ...this.puzzle.acrossClues.map(c => ({ ...c, direction: 'across' })),
            ...this.puzzle.downClues.map(c => ({ ...c, direction: 'down' }))
        ];

        for (const clue of allClues) {
            const inWord = this.direction === 'across'
                ? (clue.direction === 'across' && y === clue.y && x >= clue.x && x < clue.x + clue.length)
                : (clue.direction === 'down' && x === clue.x && y >= clue.y && y < clue.y + clue.length);
            const alsoCheck = (clue.direction === 'across' && y === clue.y && x >= clue.x && x < clue.x + clue.length)
                || (clue.direction === 'down' && x === clue.x && y >= clue.y && y < clue.y + clue.length);

            if (alsoCheck) {
                const { word: userWord, complete } = this._readWord(clue, clue.direction);
                if (complete && userWord === clue.answer) {
                    this.renderer.markWordResult(clue, clue.direction, 'correct');
                } else if (complete && userWord !== clue.answer) {
                    // Don't mark wrong mid-solving — only remove correct marker
                    this.renderer.markWordResult(clue, clue.direction, '');
                } else {
                    this.renderer.markWordResult(clue, clue.direction, '');
                }
            }
        }
    }

    _revalidateAll() {
        const allClues = [
            ...this.puzzle.acrossClues.map(c => ({ ...c, direction: 'across' })),
            ...this.puzzle.downClues.map(c => ({ ...c, direction: 'down' }))
        ];
        allClues.forEach(clue => {
            const { word, complete } = this._readWord(clue, clue.direction);
            if (complete && word === clue.answer) {
                this.renderer.markWordResult(clue, clue.direction, 'correct');
            }
        });
    }

    _readWord(clue, direction) {
        let word = '';
        let complete = true;
        for (let i = 0; i < clue.length; i++) {
            const cx = direction === 'across' ? clue.x + i : clue.x;
            const cy = direction === 'down' ? clue.y + i : clue.y;
            const letter = this.userGrid.get(`${cx},${cy}`) || '';
            if (!letter) { complete = false; break; }
            word += letter;
        }
        return { word, complete };
    }

    _isWordComplete(clue, direction) {
        for (let i = 0; i < clue.length; i++) {
            const cx = direction === 'across' ? clue.x + i : clue.x;
            const cy = direction === 'down' ? clue.y + i : clue.y;
            if (!this.userGrid.get(`${cx},${cy}`)) return false;
        }
        return true;
    }

    _checkPuzzleComplete() {
        const allFilled = [...this.puzzle.acrossClues, ...this.puzzle.downClues].every(c => {
            const dir = this.puzzle.acrossClues.includes(c) ? 'across' : 'down';
            return this._isWordComplete(c, dir);
        });
        if (!allFilled) return;

        const allCorrect = [...this.puzzle.acrossClues, ...this.puzzle.downClues].every(c => {
            const dir = this.puzzle.acrossClues.includes(c) ? 'across' : 'down';
            const { word } = this._readWord(c, dir);
            return word === c.answer;
        });

        if (allCorrect) this._onComplete();
    }

    // ── Game over ──────────────────────────────────────────────────────────

    _onComplete() {
        if (this.state === 'complete') return;
        this.state = 'complete';
        this._stopTimer();

        const stats = Storage.recordWin(this.elapsedSeconds, this.hintsUsed);
        if (this.mode === 'daily') Storage.markDailyComplete();
        Storage.clearProgress(this._progressKey());

        const wordCount = this.puzzle.acrossClues.length + this.puzzle.downClues.length;
        this.renderer.showWinModal(formatTime(this.elapsedSeconds), this.hintsUsed, wordCount);
    }

    revealAll() {
        if (!this.puzzle) return;
        for (let y = 0; y < this.puzzle.height; y++) {
            for (let x = 0; x < this.puzzle.width; x++) {
                if (this.puzzle.grid[y][x] !== null) {
                    this._revealCell(x, y);
                }
            }
        }
        this._stopTimer();
        this._saveProgress();
    }

    clearGrid() {
        if (!this.puzzle) return;
        for (const key of [...this.userGrid.keys()]) {
            if (!this.revealedCells.has(key)) {
                this.userGrid.delete(key);
                const [x, y] = key.split(',').map(Number);
                this.renderer.setCellLetter(x, y, '');
                this.renderer.setCellState(x, y, '');
            }
        }
        // Re-apply revealed state
        for (const key of this.revealedCells) {
            const [x, y] = key.split(',').map(Number);
            this.renderer.setCellState(x, y, 'revealed');
        }
        // Clear clue correct markers
        const allClues = [
            ...this.puzzle.acrossClues.map(c => ({ ...c, direction: 'across' })),
            ...this.puzzle.downClues.map(c => ({ ...c, direction: 'down' }))
        ];
        allClues.forEach(c => this.renderer.markWordResult(c, c.direction, ''));
        this._revalidateAll();
        this._saveProgress();
    }

    // ── Share ──────────────────────────────────────────────────────────────

    shareResult() {
        const wordCount = this.puzzle.acrossClues.length + this.puzzle.downClues.length;
        const text = [
            `✏️ Clue Craft — ${this.topic}`,
            `${this.difficulty.charAt(0).toUpperCase() + this.difficulty.slice(1)} · ${wordCount} words`,
            `⏱ ${formatTime(this.elapsedSeconds)}  💡 ${this.hintsUsed} hints`,
            ``,
            `Play at: https://crossword-game-indol.vercel.app`
        ].join('\n');

        if (navigator.clipboard) {
            navigator.clipboard.writeText(text)
                .then(() => this.renderer.showToast('Copied to clipboard! 📋'))
                .catch(() => this._fallbackShare(text));
        } else {
            this._fallbackShare(text);
        }
    }

    _fallbackShare(text) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        this.renderer.showToast('Copied to clipboard! 📋');
    }

    // ── Timer ──────────────────────────────────────────────────────────────

    _startTimer() {
        this._stopTimer();
        this.startTime = Date.now() - this.elapsedSeconds * 1000;
        this.renderer.setTimer(formatTime(this.elapsedSeconds));
        this.timerInterval = setInterval(() => {
            this.elapsedSeconds = Math.floor((Date.now() - this.startTime) / 1000);
            this.renderer.setTimer(formatTime(this.elapsedSeconds));
        }, 1000);
    }

    _stopTimer() {
        if (this.timerInterval) {
            clearInterval(this.timerInterval);
            this.timerInterval = null;
        }
    }

    // ── Progress persistence ───────────────────────────────────────────────

    _saveProgress() {
        if (this.state !== 'playing') return;
        const gridObj = {};
        for (const [k, v] of this.userGrid) gridObj[k] = v;
        Storage.saveProgress(this._progressKey(), {
            userGrid: gridObj,
            revealedCells: [...this.revealedCells],
            elapsedSeconds: this.elapsedSeconds,
            hintsRemaining: this.hintsRemaining,
            hintsUsed: this.hintsUsed,
            topic: this.topic,
            difficulty: this.difficulty
        });
    }

    // ── Helpers ────────────────────────────────────────────────────────────

    _findClue(x, y, direction) {
        const clues = direction === 'across' ? this.puzzle.acrossClues : this.puzzle.downClues;
        return clues.find(c => {
            if (direction === 'across') return y === c.y && x >= c.x && x < c.x + c.length;
            return x === c.x && y >= c.y && y < c.y + c.length;
        }) || null;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.game = new CrosswordGame();
});
