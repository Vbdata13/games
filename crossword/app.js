// Main application logic

class CrosswordGame {
    constructor() {
        this.puzzle = null;
        this.currentDirection = 'across';
        this.currentCell = null;
        this.currentClue = null;
        this.currentDifficulty = 'easy';

        // Timer
        this.timerInterval = null;
        this.elapsedSeconds = 0;

        // Hints
        this.hintsRemaining = 3;
        this.hintsUsed = 0;

        this.initElements();
        this.bindEvents();
    }

    initElements() {
        // Sections
        this.topicSection = document.getElementById('topic-input-section');
        this.loadingSection = document.getElementById('loading-section');
        this.gameSection = document.getElementById('game-section');
        this.winModal = document.getElementById('win-modal');

        // Inputs and buttons
        this.topicInput = document.getElementById('topic-input');
        this.generateBtn = document.getElementById('generate-btn');
        this.newPuzzleBtn = document.getElementById('new-puzzle-btn');
        this.checkBtn = document.getElementById('check-btn');
        this.revealBtn = document.getElementById('reveal-btn');
        this.clearBtn = document.getElementById('clear-btn');
        this.playAgainBtn = document.getElementById('play-again-btn');
        this.hintBtn = document.getElementById('hint-btn');

        // Timer
        this.timerEl = document.getElementById('timer');

        // Difficulty elements
        this.difficultyBtns = document.querySelectorAll('.difficulty-btn');
        this.puzzleDifficulty = document.getElementById('puzzle-difficulty');

        // Game elements
        this.puzzleTopic = document.getElementById('puzzle-topic');
        this.crosswordGrid = document.getElementById('crossword-grid');
        this.acrossClues = document.getElementById('across-clues');
        this.downClues = document.getElementById('down-clues');
        this.messageContainer = document.getElementById('message-container');
        this.messageText = document.getElementById('message-text');

        // Win modal stats
        this.winTime = document.getElementById('win-time');
        this.winHints = document.getElementById('win-hints');
        this.winWords = document.getElementById('win-words');

        // Home link
        this.homeLink = document.getElementById('home-link');

        // Topic chips
        this.topicChips = document.querySelectorAll('.topic-chip');
    }

    bindEvents() {
        this.generateBtn.addEventListener('click', () => this.generatePuzzle());
        this.topicInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.generatePuzzle();
        });

        this.homeLink.addEventListener('click', () => this.showTopicInput());
        this.newPuzzleBtn.addEventListener('click', () => this.showTopicInput());
        this.checkBtn.addEventListener('click', () => this.checkAnswers());
        this.revealBtn.addEventListener('click', () => this.revealAll());
        this.clearBtn.addEventListener('click', () => this.clearGrid());
        this.playAgainBtn.addEventListener('click', () => this.showTopicInput());
        this.hintBtn.addEventListener('click', () => this.useHint());

        // Difficulty selection
        this.difficultyBtns.forEach(btn => {
            btn.addEventListener('click', () => this.selectDifficulty(btn));
        });

        this.topicChips.forEach(chip => {
            chip.addEventListener('click', () => {
                this.topicInput.value = chip.dataset.topic;
                this.generatePuzzle();
            });
        });

        // Keyboard navigation
        document.addEventListener('keydown', (e) => this.handleKeyNavigation(e));
    }

    selectDifficulty(btn) {
        this.difficultyBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.currentDifficulty = btn.dataset.difficulty;
    }

    // ── Timer ──
    startTimer() {
        this.elapsedSeconds = 0;
        this.updateTimerDisplay();
        this.timerInterval = setInterval(() => {
            this.elapsedSeconds++;
            this.updateTimerDisplay();
        }, 1000);
    }

    stopTimer() {
        if (this.timerInterval) {
            clearInterval(this.timerInterval);
            this.timerInterval = null;
        }
    }

    updateTimerDisplay() {
        const mins = Math.floor(this.elapsedSeconds / 60);
        const secs = this.elapsedSeconds % 60;
        this.timerEl.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    formatTime(totalSeconds) {
        const mins = Math.floor(totalSeconds / 60);
        const secs = totalSeconds % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    // ── Hints ──
    useHint() {
        if (this.hintsRemaining <= 0 || !this.puzzle) return;

        // Find an empty or incorrect cell to reveal
        const inputs = document.querySelectorAll('.cell-input');
        const emptyCells = [];

        inputs.forEach(input => {
            if (!input.value || input.value.toUpperCase() !== input.dataset.answer) {
                emptyCells.push(input);
            }
        });

        if (emptyCells.length === 0) return;

        // Pick a random empty cell
        const randomCell = emptyCells[Math.floor(Math.random() * emptyCells.length)];
        randomCell.value = randomCell.dataset.answer;
        randomCell.closest('.cell').classList.add('revealed');

        // Validate the word this cell belongs to
        const x = parseInt(randomCell.dataset.x);
        const y = parseInt(randomCell.dataset.y);
        this.validateWord(x, y);

        this.hintsRemaining--;
        this.hintsUsed++;
        this.hintBtn.textContent = `Hint (${this.hintsRemaining})`;

        if (this.hintsRemaining <= 0) {
            this.hintBtn.disabled = true;
        }

        // Check if puzzle is now complete
        if (this.isPuzzleComplete() && this.isPuzzleCorrect()) {
            this.showWinModal();
        }
    }

    resetHints() {
        this.hintsRemaining = 3;
        this.hintsUsed = 0;
        this.hintBtn.textContent = 'Hint (3)';
        this.hintBtn.disabled = false;
    }

    async generatePuzzle() {
        const topic = this.topicInput.value.trim();
        if (!topic) {
            this.topicInput.focus();
            return;
        }

        this.showLoading();

        try {
            const config = DIFFICULTY_CONFIG[this.currentDifficulty];
            const words = await generateWordsWithClaude(topic, this.currentDifficulty);
            const generator = new CrosswordGenerator(words, config.gridSize);
            this.puzzle = generator.generate();

            if (this.puzzle.words.length < 2) {
                throw new Error('Could not generate a valid crossword. Try a different topic!');
            }

            this.renderPuzzle(topic);
            this.hideLoading();
            this.showGame();
            this.resetHints();
            this.startTimer();
        } catch (error) {
            this.hideLoading();
            this.showTopicInput();
            this.showMessage(error.message || 'Failed to generate puzzle. Please try again.', 'error');
        }
    }

    renderPuzzle(topic) {
        this.puzzleTopic.textContent = `${topic}`;

        // Update difficulty badge
        const difficultyLabels = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
        this.puzzleDifficulty.textContent = difficultyLabels[this.currentDifficulty];
        this.puzzleDifficulty.className = `difficulty-badge ${this.currentDifficulty}`;

        // Calculate cell size — fit within ~420px, comfortable 36-48px cells
        const maxGridPx = 420;
        const maxDim = Math.max(this.puzzle.width, this.puzzle.height);
        let cellSize = Math.floor(maxGridPx / maxDim);
        cellSize = Math.max(36, Math.min(48, cellSize));

        // Set grid dimensions and dynamic font sizes
        this.crosswordGrid.style.gridTemplateColumns = `repeat(${this.puzzle.width}, ${cellSize}px)`;
        this.crosswordGrid.style.gridTemplateRows = `repeat(${this.puzzle.height}, ${cellSize}px)`;
        this.crosswordGrid.style.setProperty('--cell-font', `${Math.max(0.9, cellSize * 0.028)}rem`);
        this.crosswordGrid.style.setProperty('--num-font', `${Math.max(0.5, cellSize * 0.014)}rem`);

        // Clear previous grid
        this.crosswordGrid.innerHTML = '';

        // Render cells
        for (let y = 0; y < this.puzzle.height; y++) {
            for (let x = 0; x < this.puzzle.width; x++) {
                const cell = document.createElement('div');
                cell.className = 'cell';
                cell.dataset.x = x;
                cell.dataset.y = y;
                cell.style.width = `${cellSize}px`;
                cell.style.height = `${cellSize}px`;

                if (this.puzzle.grid[y][x] === null) {
                    cell.classList.add('blocked');
                } else {
                    const number = this.puzzle.numberGrid[y][x];
                    if (number > 0) {
                        const numberSpan = document.createElement('span');
                        numberSpan.className = 'cell-number';
                        numberSpan.textContent = number;
                        cell.appendChild(numberSpan);
                    }

                    const input = document.createElement('input');
                    input.className = 'cell-input';
                    input.type = 'text';
                    input.maxLength = 1;
                    input.dataset.x = x;
                    input.dataset.y = y;
                    input.dataset.answer = this.puzzle.grid[y][x];

                    input.addEventListener('focus', (e) => this.onCellFocus(e));
                    input.addEventListener('input', (e) => this.onCellInput(e));
                    input.addEventListener('click', (e) => this.onCellClick(e));
                    input.addEventListener('keydown', (e) => this.onCellKeyDown(e));

                    cell.appendChild(input);
                }

                this.crosswordGrid.appendChild(cell);
            }
        }

        // Render clues
        this.renderClues();
    }

    renderClues() {
        this.acrossClues.innerHTML = '';
        this.downClues.innerHTML = '';

        this.puzzle.acrossClues.forEach(clue => {
            const li = this.createClueItem(clue, 'across');
            this.acrossClues.appendChild(li);
        });

        this.puzzle.downClues.forEach(clue => {
            const li = this.createClueItem(clue, 'down');
            this.downClues.appendChild(li);
        });
    }

    createClueItem(clue, direction) {
        const li = document.createElement('li');
        li.className = 'clue-item';
        li.dataset.number = clue.number;
        li.dataset.direction = direction;
        li.dataset.x = clue.x;
        li.dataset.y = clue.y;
        li.dataset.answer = clue.answer;

        const numberSpan = document.createElement('span');
        numberSpan.className = 'clue-number';
        numberSpan.textContent = clue.number + '.';

        const statusSpan = document.createElement('span');
        statusSpan.className = 'clue-status';

        li.appendChild(numberSpan);
        li.appendChild(document.createTextNode(' ' + clue.clue));
        li.appendChild(statusSpan);

        li.addEventListener('click', () => this.onClueClick(clue, direction));

        return li;
    }

    onCellFocus(e) {
        const input = e.target;
        const x = parseInt(input.dataset.x);
        const y = parseInt(input.dataset.y);

        this.currentCell = { x, y };
        this.highlightWord(x, y, this.currentDirection);
        this.highlightClue(x, y, this.currentDirection);
    }

    onCellClick(e) {
        const input = e.target;
        const x = parseInt(input.dataset.x);
        const y = parseInt(input.dataset.y);

        // Toggle direction if clicking the same cell
        if (this.currentCell && this.currentCell.x === x && this.currentCell.y === y) {
            this.currentDirection = this.currentDirection === 'across' ? 'down' : 'across';
        }

        this.currentCell = { x, y };
        this.highlightWord(x, y, this.currentDirection);
        this.highlightClue(x, y, this.currentDirection);
    }

    onCellKeyDown(e) {
        const input = e.target;
        const x = parseInt(input.dataset.x);
        const y = parseInt(input.dataset.y);

        if (e.key === 'Backspace') {
            e.preventDefault();
            if (input.value) {
                // Clear current cell
                input.value = '';
                this.validateWord(x, y);
            } else {
                // Move to previous cell and clear it
                this.moveToPrevCell();
                const prevInput = document.activeElement;
                if (prevInput && prevInput.classList.contains('cell-input')) {
                    prevInput.value = '';
                    const prevX = parseInt(prevInput.dataset.x);
                    const prevY = parseInt(prevInput.dataset.y);
                    this.validateWord(prevX, prevY);
                }
            }
            this.hideMessage();
        }
    }

    onCellInput(e) {
        const input = e.target;
        const value = input.value.toUpperCase().replace(/[^A-Z]/g, '');
        input.value = value;

        if (value) {
            const x = parseInt(input.dataset.x);
            const y = parseInt(input.dataset.y);
            this.validateWord(x, y);
            this.moveToNextCell();
        }

        this.hideMessage();

        // Check if puzzle is complete
        if (this.isPuzzleComplete()) {
            if (this.isPuzzleCorrect()) {
                this.showWinModal();
            }
        }
    }

    validateWord(x, y) {
        // Check all words that contain this cell
        const allClues = [...this.puzzle.acrossClues, ...this.puzzle.downClues];

        for (const clue of allClues) {
            const direction = this.puzzle.acrossClues.includes(clue) ? 'across' : 'down';
            const startX = clue.x;
            const startY = clue.y;
            const endX = direction === 'across' ? startX + clue.length - 1 : startX;
            const endY = direction === 'down' ? startY + clue.length - 1 : startY;

            // Check if current cell is part of this word
            let isPartOfWord = false;
            if (direction === 'across' && y === startY && x >= startX && x <= endX) {
                isPartOfWord = true;
            } else if (direction === 'down' && x === startX && y >= startY && y <= endY) {
                isPartOfWord = true;
            }

            if (isPartOfWord) {
                this.checkWordCompletion(clue, direction);
            }
        }
    }

    checkWordCompletion(clue, direction) {
        let userWord = '';
        let isComplete = true;

        for (let i = 0; i < clue.length; i++) {
            const cellX = direction === 'across' ? clue.x + i : clue.x;
            const cellY = direction === 'down' ? clue.y + i : clue.y;
            const input = this.getInputAt(cellX, cellY);

            if (input && input.value) {
                userWord += input.value;
            } else {
                isComplete = false;
                break;
            }
        }

        const clueItem = document.querySelector(
            `.clue-item[data-number="${clue.number}"][data-direction="${direction}"]`
        );

        if (clueItem) {
            const statusSpan = clueItem.querySelector('.clue-status');
            clueItem.classList.remove('correct', 'incorrect', 'complete');

            if (isComplete) {
                if (userWord === clue.answer) {
                    clueItem.classList.add('correct');
                    statusSpan.textContent = '\u2713';

                    // Mark cells as correct
                    for (let i = 0; i < clue.length; i++) {
                        const cellX = direction === 'across' ? clue.x + i : clue.x;
                        const cellY = direction === 'down' ? clue.y + i : clue.y;
                        const cell = this.getCellAt(cellX, cellY);
                        if (cell) {
                            cell.classList.add('word-correct');
                        }
                    }
                } else {
                    clueItem.classList.add('incorrect');
                    statusSpan.textContent = '\u2717';

                    // Mark cells as incorrect
                    for (let i = 0; i < clue.length; i++) {
                        const cellX = direction === 'across' ? clue.x + i : clue.x;
                        const cellY = direction === 'down' ? clue.y + i : clue.y;
                        const cell = this.getCellAt(cellX, cellY);
                        if (cell) {
                            cell.classList.remove('word-correct');
                        }
                    }
                }
            } else {
                statusSpan.textContent = '';
                // Remove cell status
                for (let i = 0; i < clue.length; i++) {
                    const cellX = direction === 'across' ? clue.x + i : clue.x;
                    const cellY = direction === 'down' ? clue.y + i : clue.y;
                    const cell = this.getCellAt(cellX, cellY);
                    if (cell) {
                        cell.classList.remove('word-correct');
                    }
                }
            }
        }
    }

    onClueClick(clue, direction) {
        this.currentDirection = direction;
        const input = this.getInputAt(clue.x, clue.y);
        if (input) {
            input.focus();
        }
    }

    highlightWord(x, y, direction) {
        // Clear all highlights
        document.querySelectorAll('.cell').forEach(cell => {
            cell.classList.remove('active', 'highlighted');
        });

        document.querySelectorAll('.clue-item').forEach(item => {
            item.classList.remove('active');
        });

        // Find the word that contains this cell
        const word = this.findWordAt(x, y, direction);
        if (!word) {
            // Try the other direction
            const altDirection = direction === 'across' ? 'down' : 'across';
            const altWord = this.findWordAt(x, y, altDirection);
            if (altWord) {
                this.currentDirection = altDirection;
                this.highlightWord(x, y, altDirection);
                return;
            }
        }

        if (word) {
            // Highlight all cells in the word
            for (let i = 0; i < word.word.length; i++) {
                const cellX = direction === 'across' ? word.x + i : word.x;
                const cellY = direction === 'down' ? word.y + i : word.y;
                const cell = this.getCellAt(cellX, cellY);
                if (cell) {
                    cell.classList.add('highlighted');
                }
            }
        }

        // Mark current cell as active
        const currentCellEl = this.getCellAt(x, y);
        if (currentCellEl) {
            currentCellEl.classList.add('active');
        }
    }

    highlightClue(x, y, direction) {
        const word = this.findWordAt(x, y, direction);
        if (word) {
            const clueItem = document.querySelector(
                `.clue-item[data-number="${word.number}"][data-direction="${direction}"]`
            );
            if (clueItem) {
                clueItem.classList.add('active');
                clueItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }
    }

    findWordAt(x, y, direction) {
        const clues = direction === 'across' ? this.puzzle.acrossClues : this.puzzle.downClues;

        for (const clue of clues) {
            const startX = clue.x;
            const startY = clue.y;
            const endX = direction === 'across' ? startX + clue.length - 1 : startX;
            const endY = direction === 'down' ? startY + clue.length - 1 : startY;

            if (direction === 'across') {
                if (y === startY && x >= startX && x <= endX) {
                    return { ...clue, word: clue.answer };
                }
            } else {
                if (x === startX && y >= startY && y <= endY) {
                    return { ...clue, word: clue.answer };
                }
            }
        }

        return null;
    }

    moveToNextCell() {
        if (!this.currentCell) return;

        let { x, y } = this.currentCell;

        if (this.currentDirection === 'across') {
            x++;
        } else {
            y++;
        }

        const input = this.getInputAt(x, y);
        if (input && !input.closest('.cell').classList.contains('blocked')) {
            input.focus();
        }
    }

    moveToPrevCell() {
        if (!this.currentCell) return;

        let { x, y } = this.currentCell;

        if (this.currentDirection === 'across') {
            x--;
        } else {
            y--;
        }

        const input = this.getInputAt(x, y);
        if (input && !input.closest('.cell').classList.contains('blocked')) {
            input.focus();
        }
    }

    handleKeyNavigation(e) {
        if (!this.currentCell) return;

        const { x, y } = this.currentCell;
        let newX = x, newY = y;

        switch (e.key) {
            case 'ArrowUp':
                e.preventDefault();
                newY--;
                break;
            case 'ArrowDown':
                e.preventDefault();
                newY++;
                break;
            case 'ArrowLeft':
                e.preventDefault();
                newX--;
                break;
            case 'ArrowRight':
                e.preventDefault();
                newX++;
                break;
            case 'Tab':
                e.preventDefault();
                this.moveToNextWord(e.shiftKey);
                return;
            default:
                return;
        }

        const input = this.getInputAt(newX, newY);
        if (input) {
            input.focus();

            // Update direction based on arrow key
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                this.currentDirection = 'across';
            } else {
                this.currentDirection = 'down';
            }

            this.highlightWord(newX, newY, this.currentDirection);
            this.highlightClue(newX, newY, this.currentDirection);
        }
    }

    moveToNextWord(reverse = false) {
        const clues = [...this.puzzle.acrossClues, ...this.puzzle.downClues];
        const currentWord = this.findWordAt(
            this.currentCell.x,
            this.currentCell.y,
            this.currentDirection
        );

        if (!currentWord) return;

        let currentIndex = clues.findIndex(
            c => c.number === currentWord.number &&
                ((c === this.puzzle.acrossClues.find(a => a.number === c.number) && this.currentDirection === 'across') ||
                    (c === this.puzzle.downClues.find(d => d.number === c.number) && this.currentDirection === 'down'))
        );

        if (currentIndex === -1) currentIndex = 0;

        const nextIndex = reverse
            ? (currentIndex - 1 + clues.length) % clues.length
            : (currentIndex + 1) % clues.length;

        const nextClue = clues[nextIndex];
        const isAcross = this.puzzle.acrossClues.includes(nextClue);

        this.currentDirection = isAcross ? 'across' : 'down';
        const input = this.getInputAt(nextClue.x, nextClue.y);
        if (input) {
            input.focus();
        }
    }

    getCellAt(x, y) {
        return document.querySelector(`.cell[data-x="${x}"][data-y="${y}"]`);
    }

    getInputAt(x, y) {
        return document.querySelector(`.cell-input[data-x="${x}"][data-y="${y}"]`);
    }

    checkAnswers() {
        const inputs = document.querySelectorAll('.cell-input');
        let allCorrect = true;
        let hasInput = false;

        inputs.forEach(input => {
            const cell = input.closest('.cell');
            cell.classList.remove('correct', 'incorrect');

            if (input.value) {
                hasInput = true;
                if (input.value.toUpperCase() === input.dataset.answer) {
                    cell.classList.add('correct');
                } else {
                    cell.classList.add('incorrect');
                    allCorrect = false;
                }
            } else {
                allCorrect = false;
            }
        });

        if (!hasInput) {
            this.showMessage('Enter some letters first!', 'error');
            return;
        }

        if (allCorrect && this.isPuzzleComplete()) {
            this.showWinModal();
        } else if (allCorrect) {
            this.showMessage('Looking good so far! Keep going!', 'success');
        } else {
            this.showMessage('Some letters are incorrect. Keep trying!', 'error');
        }

        // Clear the visual feedback after 2 seconds
        setTimeout(() => {
            inputs.forEach(input => {
                const cell = input.closest('.cell');
                cell.classList.remove('correct', 'incorrect');
            });
        }, 2000);
    }

    revealAll() {
        const inputs = document.querySelectorAll('.cell-input');
        inputs.forEach(input => {
            input.value = input.dataset.answer;
            input.closest('.cell').classList.add('revealed');
        });

        // Update all clue statuses
        const allClues = [...this.puzzle.acrossClues, ...this.puzzle.downClues];
        allClues.forEach(clue => {
            const direction = this.puzzle.acrossClues.includes(clue) ? 'across' : 'down';
            this.checkWordCompletion(clue, direction);
        });

        this.stopTimer();
        this.showMessage('Puzzle revealed!', 'success');
    }

    clearGrid() {
        const inputs = document.querySelectorAll('.cell-input');
        inputs.forEach(input => {
            input.value = '';
            const cell = input.closest('.cell');
            cell.classList.remove('correct', 'incorrect', 'revealed', 'word-correct');
        });

        // Clear clue statuses
        document.querySelectorAll('.clue-item').forEach(item => {
            item.classList.remove('correct', 'incorrect');
            const statusSpan = item.querySelector('.clue-status');
            if (statusSpan) statusSpan.textContent = '';
        });

        this.hideMessage();
    }

    isPuzzleComplete() {
        const inputs = document.querySelectorAll('.cell-input');
        return Array.from(inputs).every(input => input.value !== '');
    }

    isPuzzleCorrect() {
        const inputs = document.querySelectorAll('.cell-input');
        return Array.from(inputs).every(
            input => input.value.toUpperCase() === input.dataset.answer
        );
    }

    showMessage(text, type) {
        this.messageText.textContent = text;
        this.messageContainer.className = `message-container ${type}`;
        this.messageContainer.classList.remove('hidden');
    }

    hideMessage() {
        this.messageContainer.classList.add('hidden');
    }

    showLoading() {
        this.topicSection.classList.add('hidden');
        this.loadingSection.classList.remove('hidden');
        this.gameSection.classList.add('hidden');
    }

    hideLoading() {
        this.loadingSection.classList.add('hidden');
    }

    showGame() {
        this.topicSection.classList.add('hidden');
        this.gameSection.classList.remove('hidden');
    }

    showTopicInput() {
        this.stopTimer();
        this.topicSection.classList.remove('hidden');
        this.gameSection.classList.add('hidden');
        this.winModal.classList.add('hidden');
        this.topicInput.value = '';
        this.topicInput.focus();
    }

    showWinModal() {
        this.stopTimer();

        // Populate stats
        this.winTime.textContent = this.formatTime(this.elapsedSeconds);
        this.winHints.textContent = this.hintsUsed;
        this.winWords.textContent = this.puzzle.words.length;

        this.winModal.classList.remove('hidden');
    }
}

// Initialize the game when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new CrosswordGame();
});
