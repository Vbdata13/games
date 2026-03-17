// ── storage.js ──────────────────────────────────────────────────────────────
// All localStorage access lives here. Game state never touches localStorage directly.

const STORAGE_PREFIX = 'cluecraft_';
const PROGRESS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const Storage = {

    // ── Progress (mid-game state) ──────────────────────────────────────────

    saveProgress(puzzleKey, data) {
        try {
            localStorage.setItem(
                `${STORAGE_PREFIX}prog_${puzzleKey}`,
                JSON.stringify({ ...data, savedAt: Date.now() })
            );
        } catch (e) { /* quota / private mode */ }
    },

    loadProgress(puzzleKey) {
        try {
            const raw = localStorage.getItem(`${STORAGE_PREFIX}prog_${puzzleKey}`);
            if (!raw) return null;
            const data = JSON.parse(raw);
            if (Date.now() - data.savedAt > PROGRESS_TTL_MS) {
                this.clearProgress(puzzleKey);
                return null;
            }
            return data;
        } catch (e) { return null; }
    },

    clearProgress(puzzleKey) {
        try { localStorage.removeItem(`${STORAGE_PREFIX}prog_${puzzleKey}`); } catch (e) {}
    },

    // ── Stats ──────────────────────────────────────────────────────────────

    getStats() {
        try {
            const raw = localStorage.getItem(`${STORAGE_PREFIX}stats`);
            return raw ? JSON.parse(raw) : this._defaultStats();
        } catch (e) { return this._defaultStats(); }
    },

    _defaultStats() {
        return {
            totalGames: 0,
            wins: 0,
            currentStreak: 0,
            bestStreak: 0,
            totalTimeSeconds: 0,
            totalHints: 0,
            lastWinDate: null
        };
    },

    recordWin(elapsedSeconds, hintsUsed) {
        try {
            const stats = this.getStats();
            const today = new Date().toDateString();
            const yesterday = new Date(Date.now() - 86400000).toDateString();

            stats.totalGames++;
            stats.wins++;
            stats.totalTimeSeconds += elapsedSeconds;
            stats.totalHints += hintsUsed;

            if (stats.lastWinDate === today) {
                // Second win today — streak already counted
            } else if (stats.lastWinDate === yesterday) {
                stats.currentStreak++;
            } else {
                stats.currentStreak = 1;
            }

            stats.bestStreak = Math.max(stats.bestStreak, stats.currentStreak);
            stats.lastWinDate = today;

            localStorage.setItem(`${STORAGE_PREFIX}stats`, JSON.stringify(stats));
            return stats;
        } catch (e) { return null; }
    },

    // ── Daily mode ─────────────────────────────────────────────────────────

    getDailyKey() {
        const d = new Date();
        return `daily_${d.getFullYear()}_${String(d.getMonth() + 1).padStart(2, '0')}_${String(d.getDate()).padStart(2, '0')}`;
    },

    markDailyComplete() {
        try {
            localStorage.setItem(`${STORAGE_PREFIX}${this.getDailyKey()}_done`, '1');
        } catch (e) {}
    },

    isDailyComplete() {
        try {
            return !!localStorage.getItem(`${STORAGE_PREFIX}${this.getDailyKey()}_done`);
        } catch (e) { return false; }
    },

    // ── Housekeeping ───────────────────────────────────────────────────────

    pruneOldSaves() {
        try {
            const cutoff = Date.now() - PROGRESS_TTL_MS;
            const toDelete = [];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (!key || !key.startsWith(STORAGE_PREFIX)) continue;
                try {
                    const val = JSON.parse(localStorage.getItem(key));
                    if (val && val.savedAt && val.savedAt < cutoff) toDelete.push(key);
                } catch (e) {}
            }
            toDelete.forEach(k => localStorage.removeItem(k));
        } catch (e) {}
    }
};

window.Storage = Storage;
