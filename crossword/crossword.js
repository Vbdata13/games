// Crossword puzzle generation logic with Claude API integration

// Difficulty configurations
// gridSize = working canvas (larger than output — grid gets trimmed to bounding box)
const DIFFICULTY_CONFIG = {
    easy: {
        gridSize: 8,
        wordCount: 5,
        minWordLength: 3,
        maxWordLength: 5,
        clueStyle: 'straightforward and direct definitions'
    },
    medium: {
        gridSize: 10,
        wordCount: 8,
        minWordLength: 3,
        maxWordLength: 6,
        clueStyle: 'clever wordplay with some indirect hints'
    },
    hard: {
        gridSize: 13,
        wordCount: 12,
        minWordLength: 3,
        maxWordLength: 8,
        clueStyle: 'cryptic, challenging wordplay requiring lateral thinking'
    }
};

class CrosswordGenerator {
    constructor(words, gridSize = 10) {
        this.gridSize = gridSize;
        this.words = words.map(w => ({
            word: w.word.toUpperCase().replace(/[^A-Z]/g, ''),
            clue: w.clue
        })).filter(w => w.word.length >= 3);
        this.grid = [];
        this.placedWords = [];
    }

    generate() {
        let bestResult = null;
        let bestScore = -Infinity;

        for (let attempt = 0; attempt < 150; attempt++) {
            this.grid = Array(this.gridSize).fill(null).map(() =>
                Array(this.gridSize).fill(null)
            );
            this.placedWords = [];

            // Shuffle words for variety — but try longest first for better packing
            const shuffledWords = this.shuffleArray([...this.words]);
            shuffledWords.sort((a, b) => b.word.length - a.word.length);

            // Place first word in the center
            if (shuffledWords.length > 0) {
                const firstWord = shuffledWords[0];
                const startX = Math.floor((this.gridSize - firstWord.word.length) / 2);
                const startY = Math.floor(this.gridSize / 2);

                if (startX >= 0 && startX + firstWord.word.length <= this.gridSize) {
                    this.placeWord(firstWord, startX, startY, 'across');
                }
            }

            // Try to place remaining words
            for (let i = 1; i < shuffledWords.length; i++) {
                this.tryPlaceWord(shuffledWords[i]);
            }

            // Score this attempt: prioritize word count, then density
            const wordCount = this.placedWords.length;
            const bbox = this.getBoundingBox();
            const area = bbox ? (bbox.maxX - bbox.minX + 1) * (bbox.maxY - bbox.minY + 1) : 0;
            const letterCount = this.countUniqueLetterCells();
            const density = area > 0 ? letterCount / area : 0;
            // Word count is most important, then density of the grid
            const attemptScore = wordCount * 1000 + density * 500;

            if (attemptScore > bestScore) {
                bestScore = attemptScore;
                bestResult = {
                    grid: this.grid.map(row => [...row]),
                    placedWords: [...this.placedWords]
                };
            }

            // If we placed all words, keep trying for a more compact result
            // but stop after 50 more attempts
            if (wordCount >= this.words.length && attempt > 50) {
                break;
            }
        }

        // Use best result
        if (bestResult) {
            this.grid = bestResult.grid;
            this.placedWords = bestResult.placedWords;
        }

        return this.buildPuzzleData();
    }

    getBoundingBox() {
        if (this.placedWords.length === 0) return null;
        let minX = this.gridSize, maxX = 0, minY = this.gridSize, maxY = 0;
        for (const placed of this.placedWords) {
            minX = Math.min(minX, placed.x);
            minY = Math.min(minY, placed.y);
            if (placed.direction === 'across') {
                maxX = Math.max(maxX, placed.x + placed.word.length - 1);
                maxY = Math.max(maxY, placed.y);
            } else {
                maxX = Math.max(maxX, placed.x);
                maxY = Math.max(maxY, placed.y + placed.word.length - 1);
            }
        }
        return { minX, maxX, minY, maxY };
    }

    countUniqueLetterCells() {
        const bbox = this.getBoundingBox();
        if (!bbox) return 0;
        let count = 0;
        for (let y = bbox.minY; y <= bbox.maxY; y++) {
            for (let x = bbox.minX; x <= bbox.maxX; x++) {
                if (this.grid[y][x] !== null) count++;
            }
        }
        return count;
    }

    shuffleArray(array) {
        for (let i = array.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [array[i], array[j]] = [array[j], array[i]];
        }
        return array;
    }

    placeWord(wordObj, x, y, direction) {
        const word = wordObj.word;
        for (let i = 0; i < word.length; i++) {
            if (direction === 'across') {
                this.grid[y][x + i] = word[i];
            } else {
                this.grid[y + i][x] = word[i];
            }
        }
        this.placedWords.push({
            ...wordObj,
            x,
            y,
            direction
        });
    }

    tryPlaceWord(wordObj) {
        const word = wordObj.word;
        const placements = [];

        // Try to find intersections with placed words
        for (const placed of this.placedWords) {
            for (let i = 0; i < word.length; i++) {
                for (let j = 0; j < placed.word.length; j++) {
                    if (word[i] === placed.word[j]) {
                        let x, y, direction;

                        if (placed.direction === 'across') {
                            // Place new word vertically
                            x = placed.x + j;
                            y = placed.y - i;
                            direction = 'down';
                        } else {
                            // Place new word horizontally
                            x = placed.x - i;
                            y = placed.y + j;
                            direction = 'across';
                        }

                        if (this.canPlaceWord(word, x, y, direction)) {
                            const score = this.scorePlacement(word, x, y, direction);
                            placements.push({ x, y, direction, score });
                        }
                    }
                }
            }
        }

        // Sort by score and pick the best one
        if (placements.length > 0) {
            placements.sort((a, b) => b.score - a.score);
            const best = placements[0];
            this.placeWord(wordObj, best.x, best.y, best.direction);
            return true;
        }

        return false;
    }

    canPlaceWord(word, x, y, direction) {
        // Check bounds
        if (x < 0 || y < 0) return false;
        if (direction === 'across' && x + word.length > this.gridSize) return false;
        if (direction === 'down' && y + word.length > this.gridSize) return false;

        let hasIntersection = false;

        // Check each cell the word would occupy
        for (let i = 0; i < word.length; i++) {
            const cx = direction === 'across' ? x + i : x;
            const cy = direction === 'down' ? y + i : y;

            const currentCell = this.grid[cy][cx];

            if (currentCell !== null) {
                // Cell is occupied — must match the letter (intersection)
                if (currentCell !== word[i]) {
                    return false;
                }
                hasIntersection = true;
            } else {
                // Cell is empty — check that no perpendicular neighbors have letters
                // This prevents invalid adjacency (e.g., "CUMINP" in same row)
                if (direction === 'across') {
                    // For across words: no letters above or below empty cells
                    if (cy > 0 && this.grid[cy - 1][cx] !== null) return false;
                    if (cy < this.gridSize - 1 && this.grid[cy + 1][cx] !== null) return false;
                } else {
                    // For down words: no letters left or right of empty cells
                    if (cx > 0 && this.grid[cy][cx - 1] !== null) return false;
                    if (cx < this.gridSize - 1 && this.grid[cy][cx + 1] !== null) return false;
                }
            }
        }

        // Check cell directly BEFORE the word start (must be empty)
        if (direction === 'across') {
            if (x > 0 && this.grid[y][x - 1] !== null) return false;
        } else {
            if (y > 0 && this.grid[y - 1][x] !== null) return false;
        }

        // Check cell directly AFTER the word end (must be empty)
        if (direction === 'across') {
            const endX = x + word.length;
            if (endX < this.gridSize && this.grid[y][endX] !== null) return false;
        } else {
            const endY = y + word.length;
            if (endY < this.gridSize && this.grid[endY][x] !== null) return false;
        }

        return hasIntersection || this.placedWords.length === 0;
    }

    scorePlacement(word, x, y, direction) {
        let score = 0;

        // Heavy bonus for intersections — this is the #1 priority
        let intersections = 0;
        for (let i = 0; i < word.length; i++) {
            const cx = direction === 'across' ? x + i : x;
            const cy = direction === 'down' ? y + i : y;
            if (this.grid[cy][cx] !== null) {
                intersections++;
                score += 40;  // Strong bonus per intersection
            }
        }

        // Extra bonus for multiple intersections
        if (intersections >= 2) score += intersections * 30;

        // Compute bounding box with this new word included
        let bMinX = this.gridSize, bMaxX = 0, bMinY = this.gridSize, bMaxY = 0;
        for (const placed of this.placedWords) {
            bMinX = Math.min(bMinX, placed.x);
            bMinY = Math.min(bMinY, placed.y);
            if (placed.direction === 'across') {
                bMaxX = Math.max(bMaxX, placed.x + placed.word.length - 1);
                bMaxY = Math.max(bMaxY, placed.y);
            } else {
                bMaxX = Math.max(bMaxX, placed.x);
                bMaxY = Math.max(bMaxY, placed.y + placed.word.length - 1);
            }
        }
        const newMinX = Math.min(bMinX, x);
        const newMinY = Math.min(bMinY, y);
        const newMaxX = Math.max(bMaxX, direction === 'across' ? x + word.length - 1 : x);
        const newMaxY = Math.max(bMaxY, direction === 'down' ? y + word.length - 1 : y);
        const newWidth = newMaxX - newMinX + 1;
        const newHeight = newMaxY - newMinY + 1;
        const area = newWidth * newHeight;

        // Very heavy penalty for expanding the bounding box
        score -= area * 5;

        // Penalize aspect ratio imbalance (prefer squarish grids)
        const ratio = Math.max(newWidth, newHeight) / Math.max(1, Math.min(newWidth, newHeight));
        score -= ratio * 10;

        // Bonus for staying within the current bounding box (no expansion)
        const oldWidth = bMaxX - bMinX + 1;
        const oldHeight = bMaxY - bMinY + 1;
        if (newWidth <= oldWidth && newHeight <= oldHeight) {
            score += 50;  // Big bonus for not expanding the grid
        }

        return score;
    }

    buildPuzzleData() {
        // Find the tight bounding box of all placed words
        let minX = this.gridSize, maxX = 0, minY = this.gridSize, maxY = 0;

        for (const placed of this.placedWords) {
            minX = Math.min(minX, placed.x);
            minY = Math.min(minY, placed.y);
            if (placed.direction === 'across') {
                maxX = Math.max(maxX, placed.x + placed.word.length - 1);
                maxY = Math.max(maxY, placed.y);
            } else {
                maxX = Math.max(maxX, placed.x);
                maxY = Math.max(maxY, placed.y + placed.word.length - 1);
            }
        }

        // Trimmed dimensions — exactly the bounding box, no wasted space
        const width = maxX - minX + 1;
        const height = maxY - minY + 1;

        // Build the trimmed grid
        const trimmedGrid = Array(height).fill(null).map(() => Array(width).fill(null));

        for (const placed of this.placedWords) {
            for (let i = 0; i < placed.word.length; i++) {
                if (placed.direction === 'across') {
                    const gx = placed.x - minX + i;
                    const gy = placed.y - minY;
                    trimmedGrid[gy][gx] = placed.word[i];
                } else {
                    const gx = placed.x - minX;
                    const gy = placed.y - minY + i;
                    trimmedGrid[gy][gx] = placed.word[i];
                }
            }
        }

        // Adjust word positions relative to trimmed grid origin
        const adjustedWords = this.placedWords.map(w => ({
            ...w,
            x: w.x - minX,
            y: w.y - minY
        }));

        // Build number grid and clues
        const numberGrid = Array(height).fill(null).map(() => Array(width).fill(0));
        let clueNumber = 1;

        const acrossClues = [];
        const downClues = [];

        // Sort words by position for numbering (top-to-bottom, left-to-right)
        const sortedByPosition = [...adjustedWords].sort((a, b) => {
            if (a.y !== b.y) return a.y - b.y;
            return a.x - b.x;
        });

        for (const wordData of sortedByPosition) {
            if (wordData.x < 0 || wordData.y < 0 || wordData.x >= width || wordData.y >= height) continue;

            const existingNumber = numberGrid[wordData.y][wordData.x];

            if (existingNumber === 0) {
                numberGrid[wordData.y][wordData.x] = clueNumber;
                wordData.number = clueNumber;
                clueNumber++;
            } else {
                wordData.number = existingNumber;
            }

            const clueData = {
                number: wordData.number,
                clue: wordData.clue,
                answer: wordData.word,
                x: wordData.x,
                y: wordData.y,
                length: wordData.word.length
            };

            if (wordData.direction === 'across') {
                acrossClues.push(clueData);
            } else {
                downClues.push(clueData);
            }
        }

        acrossClues.sort((a, b) => a.number - b.number);
        downClues.sort((a, b) => a.number - b.number);

        return {
            grid: trimmedGrid,
            width,
            height,
            numberGrid,
            acrossClues,
            downClues,
            words: adjustedWords
        };
    }
}

// Generate crossword words via server-side proxy (API key hidden on server)
async function generateWordsWithClaude(topic, difficulty = 'easy') {
    try {
        const response = await fetch('/api/generate', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ topic, difficulty })
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.error || `API request failed: ${response.status}`);
        }

        const data = await response.json();

        if (!data.words || !Array.isArray(data.words)) {
            throw new Error('Invalid response format from server');
        }

        console.log(`Generated ${data.words.length} valid words for ${difficulty} mode`);
        return data.words;
    } catch (error) {
        console.error('API error:', error);
        throw error;
    }
}

// Export for use in app.js
window.CrosswordGenerator = CrosswordGenerator;
window.generateWordsWithClaude = generateWordsWithClaude;
window.DIFFICULTY_CONFIG = DIFFICULTY_CONFIG;
