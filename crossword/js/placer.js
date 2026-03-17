// ── placer.js ────────────────────────────────────────────────────────────────
// Deterministic crossword placement algorithm.
//
// Claude's job: generate words + clues (what LLMs are good at).
// This file's job: place them on a grid (what algorithms are good at).
//
// Algorithm:
//   1. Sort words longest-first (more letters = more intersection candidates)
//   2. Place longest word horizontally at grid centre
//   3. For each remaining word, enumerate every valid intersection with placed
//      words, score each candidate, pick the best
//   4. Run ATTEMPTS shuffled orderings and keep the result with the most words
//
// Intersection maths (the key formula):
//   Placed word A at (ax, ay) going across, A[i] == B[j] for new word B:
//     B goes DOWN  starting at  x = ax + i,  y = ay - j
//   Placed word A at (ax, ay) going down, A[i] == B[j] for new word B:
//     B goes ACROSS starting at  x = ax - j,  y = ay + i

const ATTEMPTS = 25;   // number of shuffled orderings to try

class Placer {
    constructor(words, maxGrid = 21) {
        this.maxGrid = maxGrid;
        // words: [{ word: 'KING', clue: '...' }, ...]
        this.words = words.map(w => ({
            word: w.word.toUpperCase().replace(/[^A-Z]/g, ''),
            clue: w.clue
        })).filter(w => w.word.length >= 3);
    }

    // Run multiple shuffled attempts and return the best result
    run() {
        let best = null;
        let bestScore = -Infinity;

        // Sort longest-first as the base ordering
        const sorted = [...this.words].sort((a, b) => b.word.length - a.word.length);

        for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
            // First attempt: pure longest-first. Rest: shuffle after the first word.
            let order;
            if (attempt === 0) {
                order = sorted;
            } else {
                order = [sorted[0], ...shuffle(sorted.slice(1))];
            }

            const result = this._attempt(order);
            const score = result.placed.length * 1000 - this._boundingArea(result.placed);

            if (score > bestScore) {
                bestScore = score;
                best = result;
            }

            // Stop early if all words placed
            if (result.placed.length === this.words.length) break;
        }

        return best;
    }

    _attempt(order) {
        const grid = new Map();  // "x,y" -> letter
        const placed = [];       // { word, clue, x, y, direction }

        // Place first word horizontally at the canvas centre
        const first = order[0];
        const cx = Math.floor((this.maxGrid - first.word.length) / 2);
        const cy = Math.floor(this.maxGrid / 2);
        placeWord(grid, placed, first, cx, cy, 'across');

        // Place remaining words
        for (let i = 1; i < order.length; i++) {
            this._placeOne(grid, placed, order[i]);
        }

        return { placed };
    }

    _placeOne(grid, placed, wordObj) {
        const w = wordObj.word;
        const candidates = [];

        for (const p of placed) {
            for (let pi = 0; pi < p.word.length; pi++) {
                for (let wi = 0; wi < w.length; wi++) {
                    if (p.word[pi] !== w[wi]) continue;

                    // Calculate starting position for the new word,
                    // perpendicular to the placed word, intersecting at
                    // placed[pi] / new[wi]
                    let nx, ny, dir;
                    if (p.direction === 'across') {
                        // New word goes DOWN
                        nx = p.x + pi;
                        ny = p.y - wi;
                        dir = 'down';
                    } else {
                        // New word goes ACROSS
                        nx = p.x - wi;
                        ny = p.y + pi;
                        dir = 'across';
                    }

                    if (canPlace(grid, placed, w, nx, ny, dir, this.maxGrid)) {
                        const score = scorePlacement(grid, placed, w, nx, ny, dir);
                        candidates.push({ nx, ny, dir, score });
                    }
                }
            }
        }

        if (candidates.length === 0) return false;

        candidates.sort((a, b) => b.score - a.score);
        const best = candidates[0];
        placeWord(grid, placed, wordObj, best.nx, best.ny, best.dir);
        return true;
    }

    _boundingArea(placed) {
        if (!placed.length) return 0;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const w of placed) {
            const ex = w.direction === 'across' ? w.x + w.word.length - 1 : w.x;
            const ey = w.direction === 'down'   ? w.y + w.word.length - 1 : w.y;
            minX = Math.min(minX, w.x); maxX = Math.max(maxX, ex);
            minY = Math.min(minY, w.y); maxY = Math.max(maxY, ey);
        }
        return (maxX - minX + 1) * (maxY - minY + 1);
    }
}

// ── Grid helpers ─────────────────────────────────────────────────────────────

function canPlace(grid, placed, word, x, y, direction, maxGrid = 21) {
    // 1. Bounds
    if (x < 0 || y < 0) return false;
    if (direction === 'across' && x + word.length > maxGrid) return false;
    if (direction === 'down'   && y + word.length > maxGrid) return false;

    let intersections = 0;

    for (let i = 0; i < word.length; i++) {
        const cx = direction === 'across' ? x + i : x;
        const cy = direction === 'down'   ? y + i : y;
        const key = `${cx},${cy}`;
        const existing = grid.get(key);

        if (existing !== undefined) {
            // 2. Letter match at intersection
            if (existing !== word[i]) return false;
            intersections++;
        } else {
            // 3. Parallel adjacency — empty cell must not touch a parallel letter
            if (direction === 'across') {
                if (grid.has(`${cx},${cy - 1}`) || grid.has(`${cx},${cy + 1}`)) return false;
            } else {
                if (grid.has(`${cx - 1},${cy}`) || grid.has(`${cx + 1},${cy}`)) return false;
            }
        }
    }

    // 4. Cell before word start must be empty
    if (direction === 'across' && grid.has(`${x - 1},${y}`)) return false;
    if (direction === 'down'   && grid.has(`${x},${y - 1}`)) return false;

    // 5. Cell after word end must be empty
    if (direction === 'across' && grid.has(`${x + word.length},${y}`)) return false;
    if (direction === 'down'   && grid.has(`${x},${y + word.length}`)) return false;

    // 6. Must intersect at least one existing word
    return intersections > 0;
}

function scorePlacement(grid, placed, word, x, y, direction) {
    let intersections = 0;
    for (let i = 0; i < word.length; i++) {
        const cx = direction === 'across' ? x + i : x;
        const cy = direction === 'down'   ? y + i : y;
        if (grid.has(`${cx},${cy}`)) intersections++;
    }

    // Strong reward for intersections
    let score = intersections * 40;
    if (intersections >= 2) score += intersections * 20; // bonus for double+ crossings

    // Penalty for bounding-box expansion
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of placed) {
        const ex = p.direction === 'across' ? p.x + p.word.length - 1 : p.x;
        const ey = p.direction === 'down'   ? p.y + p.word.length - 1 : p.y;
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, ex);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, ey);
    }
    const ex = direction === 'across' ? x + word.length - 1 : x;
    const ey = direction === 'down'   ? y + word.length - 1 : y;
    const newMinX = Math.min(minX, x), newMaxX = Math.max(maxX, ex);
    const newMinY = Math.min(minY, y), newMaxY = Math.max(maxY, ey);
    const area = (newMaxX - newMinX + 1) * (newMaxY - newMinY + 1);
    score -= area * 8;

    // Prefer balanced (squarish) aspect ratio
    const w = newMaxX - newMinX + 1;
    const h = newMaxY - newMinY + 1;
    const ratio = Math.max(w, h) / Math.max(1, Math.min(w, h));
    score -= ratio * 30;

    return score;
}

function placeWord(grid, placed, wordObj, x, y, direction) {
    for (let i = 0; i < wordObj.word.length; i++) {
        const cx = direction === 'across' ? x + i : x;
        const cy = direction === 'down'   ? y + i : y;
        grid.set(`${cx},${cy}`, wordObj.word[i]);
    }
    placed.push({ ...wordObj, x, y, direction });
}

function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

window.Placer = Placer;
