// ── validator.js ────────────────────────────────────────────────────────────
// Validates a crossword layout returned by the API and builds the puzzle data
// structure used by the rest of the game.

// Returns { valid, words, errors }
function validateLayout(words, gridWidth, gridHeight) {
    if (!words || words.length < 3) {
        return { valid: false, words: [], errors: ['Too few words (minimum 3)'] };
    }

    const errors = [];

    // ── 1. Bounds check ────────────────────────────────────────────────────
    const inBounds = [];
    for (const w of words) {
        const { word, x, y, direction } = w;
        if (x < 0 || y < 0) {
            errors.push(`"${word}" has negative coordinates (${x},${y})`);
            continue;
        }
        if (direction === 'across' && x + word.length > gridWidth) {
            errors.push(`"${word}" at (${x},${y}) extends beyond right edge (needs x+${word.length} ≤ ${gridWidth})`);
            continue;
        }
        if (direction === 'down' && y + word.length > gridHeight) {
            errors.push(`"${word}" at (${x},${y}) extends beyond bottom edge (needs y+${word.length} ≤ ${gridHeight})`);
            continue;
        }
        inBounds.push(w);
    }

    if (inBounds.length < 3) {
        return { valid: false, words: inBounds, errors };
    }

    // ── 2. Letter conflict check ───────────────────────────────────────────
    const letterMap = new Map(); // "x,y" -> { letter, word }
    const conflictFree = [];

    for (const w of inBounds) {
        let wordOk = true;
        for (let i = 0; i < w.word.length; i++) {
            const cx = w.direction === 'across' ? w.x + i : w.x;
            const cy = w.direction === 'down' ? w.y + i : w.y;
            const key = `${cx},${cy}`;
            const letter = w.word[i];

            if (letterMap.has(key)) {
                const existing = letterMap.get(key);
                if (existing.letter !== letter) {
                    errors.push(
                        `Letter conflict at (${cx},${cy}): "${existing.word}" has "${existing.letter}", "${w.word}" has "${letter}"`
                    );
                    wordOk = false;
                }
            } else {
                letterMap.set(key, { letter, word: w.word });
            }
        }
        if (wordOk) conflictFree.push(w);
    }

    if (errors.length > 0) {
        return { valid: false, words: conflictFree, errors };
    }

    // ── 3. Connectivity check (BFS) ────────────────────────────────────────
    // Two words are connected if they share at least one cell
    const cellsPerWord = conflictFree.map(w => getWordCells(w));

    const adj = conflictFree.map(() => new Set());
    for (let i = 0; i < conflictFree.length; i++) {
        for (let j = i + 1; j < conflictFree.length; j++) {
            for (const cell of cellsPerWord[i]) {
                if (cellsPerWord[j].has(cell)) {
                    adj[i].add(j);
                    adj[j].add(i);
                    break;
                }
            }
        }
    }

    const visited = new Set([0]);
    const queue = [0];
    while (queue.length) {
        const curr = queue.shift();
        for (const nbr of adj[curr]) {
            if (!visited.has(nbr)) {
                visited.add(nbr);
                queue.push(nbr);
            }
        }
    }

    if (visited.size < conflictFree.length) {
        const disconnected = conflictFree
            .filter((_, i) => !visited.has(i))
            .map(w => w.word);
        errors.push(`Disconnected words (not linked to the main grid): ${disconnected.join(', ')}`);
        return { valid: false, words: conflictFree, errors };
    }

    return { valid: true, words: conflictFree, errors: [] };
}

function getWordCells(w) {
    const cells = new Set();
    for (let i = 0; i < w.word.length; i++) {
        const cx = w.direction === 'across' ? w.x + i : w.x;
        const cy = w.direction === 'down' ? w.y + i : w.y;
        cells.add(`${cx},${cy}`);
    }
    return cells;
}

// ── buildPuzzleData ─────────────────────────────────────────────────────────
// Converts a validated word array into the full puzzle data structure.

function buildPuzzleData(words) {
    // Find bounding box
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const w of words) {
        const endX = w.direction === 'across' ? w.x + w.word.length - 1 : w.x;
        const endY = w.direction === 'down' ? w.y + w.word.length - 1 : w.y;
        minX = Math.min(minX, w.x);
        minY = Math.min(minY, w.y);
        maxX = Math.max(maxX, endX);
        maxY = Math.max(maxY, endY);
    }

    const width = maxX - minX + 1;
    const height = maxY - minY + 1;

    // Normalize all word positions to start at (0,0)
    const normalized = words.map(w => ({ ...w, x: w.x - minX, y: w.y - minY }));

    // Build answer grid (null = black cell)
    const grid = Array.from({ length: height }, () => Array(width).fill(null));
    for (const w of normalized) {
        for (let i = 0; i < w.word.length; i++) {
            const cx = w.direction === 'across' ? w.x + i : w.x;
            const cy = w.direction === 'down' ? w.y + i : w.y;
            grid[cy][cx] = w.word[i];
        }
    }

    // Assign clue numbers — sort top-to-bottom, left-to-right
    const sorted = [...normalized].sort((a, b) => a.y !== b.y ? a.y - b.y : a.x - b.x);
    const numberGrid = Array.from({ length: height }, () => Array(width).fill(0));
    let clueNum = 1;

    const acrossClues = [];
    const downClues = [];

    for (const w of sorted) {
        if (numberGrid[w.y][w.x] === 0) {
            numberGrid[w.y][w.x] = clueNum;
            w.number = clueNum;
            clueNum++;
        } else {
            w.number = numberGrid[w.y][w.x];
        }

        const entry = {
            number: w.number,
            clue: w.clue,
            answer: w.word,
            x: w.x,
            y: w.y,
            length: w.word.length,
            direction: w.direction
        };

        if (w.direction === 'across') acrossClues.push(entry);
        else downClues.push(entry);
    }

    acrossClues.sort((a, b) => a.number - b.number);
    downClues.sort((a, b) => a.number - b.number);

    return { grid, width, height, numberGrid, acrossClues, downClues };
}

window.validateLayout = validateLayout;
window.buildPuzzleData = buildPuzzleData;
