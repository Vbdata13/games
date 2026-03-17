# Games Project — Claude Instructions

## Project Structure
```
/Users/cyberpunkvb/Desktop/Vibe coding/Games/   ← git repo root (this dir)
├── crossword/        — Clue Craft AI crossword game
├── daily-discovery/  — Daily Discovery element-combination game
└── .claude/
    └── launch.json   — Preview dev servers (ports 3006, 3007)
```

Related repo (separate git project):
```
/Users/cyberpunkvb/Desktop/Vibe coding/Personal-Site/   — vigneshbalaji.com
```

---

## Vercel Deployment

### Deploy a project
```bash
cd crossword        # or daily-discovery, or Personal-Site
vercel --prod
```

### Custom domain alias gotcha
`vercel --prod` does NOT automatically reassign custom domain aliases to the new deployment.
After deploying, check if the custom domain updated. If not, manually alias:
```bash
vercel alias set <new-deployment-url>.vercel.app <custom-domain>
# Example:
vercel alias set personal-site-nkz1682y5-vigneshs-projects-c9397555.vercel.app vigneshbalaji.com
```
Find the new deployment URL in the `vercel --prod` output (line: `✅  Production: https://...vercel.app`).

### Check which deployment a domain points to
```bash
vercel alias ls | grep vigneshbalaji.com
```

---

## Personal Website — vigneshbalaji.com
- **Repo:** `/Users/cyberpunkvb/Desktop/Vibe coding/Personal-Site/`
- **Live:** https://vigneshbalaji.com
- **Stack:** Plain HTML/CSS/JS, no build step
- **vercel.json:** `{ "buildCommand": "", "outputDirectory": ".", "framework": null }`
- Projects section is in `index.html` — add new project cards there
- Card structure: icon, title, label, description, tags, action buttons

---

## Crossword Game — Clue Craft

**Live:** https://crossword-game-indol.vercel.app
**Stack:** Vanilla HTML/CSS/JS + Vercel serverless
**Claude model:** `claude-sonnet-4-6`

### File Map
```
crossword/
├── index.html          — Shell
├── styles.css          — Full design system
├── js/
│   ├── storage.js      — localStorage (progress, stats, daily)
│   ├── validator.js    — buildPuzzleData() + layout validation
│   ├── placer.js       — Deterministic crossword placement algorithm
│   ├── renderer.js     — All DOM (Renderer class)
│   └── game.js         — State machine + all logic (CrosswordGame class)
├── api/
│   └── generate.js     — Vercel serverless, calls Claude SDK
├── package.json        — @anthropic-ai/sdk
└── vercel.json         — Static serve + /api/* serverless
```

### Architecture Notes
- Claude API generates word+clue list; `Placer` does grid layout (separation of concerns)
- `Placer` constructor takes `maxGrid` param — controls bounding canvas size
- `buildPuzzleData()` in validator.js converts placed words → 2D grid + clue numbers
- Grid cells are `<div>` elements, not `<input>` — one hidden `#capture-input` handles all keyboard input
- Mobile: custom on-screen keyboard shown via `(hover: none) and (pointer: coarse)` media query
- Pre-warm cache: `_prewarm()` fires on page load, silently generates daily puzzle into `this._cache`

### Difficulty Config (current)
| Tier   | Words | maxGrid canvas | Word Length  | Clue Style            |
|--------|-------|----------------|--------------|-----------------------|
| Easy   | 7     | 9              | 3–6 letters  | Direct definitions    |
| Medium | 10    | 11             | 4–9 letters  | Wordplay/indirect     |
| Hard   | 13    | 15             | 4–12 letters | Cryptic/misdirection  |

maxGrid sizing in game.js: `n <= 7 ? 9 : n <= 10 ? 11 : 15`

### Grid CSS — Gap Approach
Gridlines use CSS Grid gap + background color (NOT cell borders):
```css
.crossword-grid { gap: 1px; background: #555; }  /* #555 = gridline color */
.cell           { background: white; border: none; }
.cell.blocked   { background: #111; }             /* darker than gap → line shows */
```
Cell size formula accounts for gaps: `rawSize = Math.floor((maxPx - (dim - 1)) / dim)`

### Scoring Tuning (placer.js)
- Area penalty: `score -= area * 8` (strong — keeps grid compact)
- Aspect ratio penalty: `score -= ratio * 30` (encourages square grids)
- Intersection reward: `intersections * 40` + bonus for 2+ crossings

### Hints System
- 5 hints per puzzle
- Letter hint: reveals current cell (costs 1)
- Word hint: reveals current word (costs 2)
- Revealed cells are locked

### Daily Mode
- 30 rotating topics in `DAILY_TOPICS` array in game.js
- Seeded by days since 2026-01-01
- Progress tracked per-day in localStorage

---

## Daily Discovery Game
- **Files:** `daily-discovery/` — self-contained `index.html` + `api/combine.js`
- Element combination game (Infinite Craft style)

---

## Local Preview Servers
Configured in `.claude/launch.json`:
- `crossword-dev` → http://localhost:3006 (serves `crossword/`)
- `personal-site-dev` → http://localhost:3007 (serves `Personal-Site/`)

Use `preview_start` tool to launch. Do NOT use Bash for running servers.
