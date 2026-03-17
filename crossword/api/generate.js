const Anthropic = require('@anthropic-ai/sdk');

// ── Difficulty configs ──────────────────────────────────────────────────────

const DIFFICULTY_CONFIG = {
    easy: {
        wordCount: 7,
        minLength: 3,
        maxLength: 6,
        clueStyle: `Clues should be clear and direct, but require actual knowledge of the topic — not just a synonym you'd find in a dictionary. The answer should be recognisable to anyone familiar with the subject.

Good clue examples (notice: specific to the topic, no padding, 4–8 words):
- "Sport's holy grail, handed over in June" → TROPHY
- "Whistle-blower on the court" → REF
- "Netting the ball earns you these" → POINTS
- "Free ___, awarded after a foul" → THROW

Avoid:
- Vague definitions ("A type of ball", "Something used in the game")
- Clues so generic they could describe anything ("Circular object", "Place to play")`
    },
    medium: {
        wordCount: 10,
        minLength: 4,
        maxLength: 9,
        clueStyle: `Clues should be indirect and witty — the solver should think of the wrong thing first, then get the "aha" moment. Use double meanings, cultural references, or unexpected angles on familiar terms.

Good clue examples (notice: misdirects, then clicks into place):
- "Six rings, one city, one man in the nineties" → JORDAN
- "A monarch's court, but make it athletic" → ARENA
- "What a thief and a point guard both do" → STEAL
- "Rubber meets the road — or the court" → BOUNCE
- "Carried the team on his back, literally" → PIGGYBACK ... no.
- "Scoreboard's bottom number for the losers" → DEFICIT

Avoid:
- Clues that directly state the answer ("Jordan's number minus 17" is too transparent)
- Pure definitions with no wordplay or misdirection`
    },
    hard: {
        wordCount: 13,
        minLength: 4,
        maxLength: 12,
        clueStyle: `Write clues in a cryptic crossword style: each clue should have a surface reading (a plausible sentence about something) and a hidden structure that leads to the answer. Use these techniques:

DOUBLE DEFINITION — two different meanings of the answer, side by side:
- "Bounce back and revive" → REBOUND (to bounce back / to recover)
- "Fine and penalty" → CHARGE (financial charge / basketball charge)

HIDDEN WORD — the answer is concealed inside the clue, signalled by "in", "inside", "contains", "part of":
- "Found inside the arCHERy compound" → HER
- "Spotted in 'fast break offensive'" → REAK ... pick careful hidden words

ANAGRAM — jumbled letters, signalled by "confused", "scrambled", "upset", "wild":
- "ALERTS scrambled by the defense" → STEALER ... think carefully: must be exact anagram
- "Wild CHASE erupts at the buzzer" → ACHES? No — verify the anagram is exact before using

MISDIRECTION — clue reads as if about one thing, answer is another:
- "It follows a period, but not punctuation" → OVERTIME
- "Where you end up after too many fouls" → BENCH

Rules: Every clue must have one unambiguous answer. Verify anagrams are exact. Hidden words must be consecutive letters.`
    }
};

// ── In-memory rate limiting ─────────────────────────────────────────────────

const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 10;

function isRateLimited(ip) {
    const now = Date.now();
    const entry = rateLimitMap.get(ip) || { count: 0, windowStart: now };
    if (now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
        entry.count = 0;
        entry.windowStart = now;
    }
    entry.count++;
    rateLimitMap.set(ip, entry);
    return entry.count > RATE_LIMIT_MAX;
}

// ── Prompt builder ──────────────────────────────────────────────────────────

function buildPrompt(topic, difficulty, config) {
    return `You are a skilled crossword puzzle editor. Create a high-quality word list with clues for a "${topic}" themed crossword.

DIFFICULTY: ${difficulty.toUpperCase()}

WORD SELECTION — exactly ${config.wordCount} words, ${config.minLength}–${config.maxLength} letters each:
- Letters A–Z only (no spaces, hyphens, or apostrophes — e.g. MICHAELJORDAN is invalid, JORDAN is fine)
- Include a deliberate mix: specific people or places, actions or verbs, objects, positions, and concepts — all tied to "${topic}"
- Include at least one or two less-obvious or surprising choices — words that an enthusiast of "${topic}" would appreciate but a casual observer might not immediately think of
- Vary word lengths across the allowed range to create an interesting grid
- No word should be a repeat or trivially derived from another word in the list

CLUE STYLE — ${config.clueStyle}

CLUE QUALITY RULES (non-negotiable):
1. Every clue must have exactly one correct answer — no ambiguity
2. Never use the answer word (or an obvious form of it) inside the clue
3. Keep clues concise: 4–10 words is ideal
4. The clue must be specific enough that topic knowledge helps — avoid clues that could apply to any subject
5. No clue should read like a dictionary entry ("A type of X used for Y")

Return ONLY valid JSON — no markdown, no explanation:
{ "words": [{ "word": "TIMEOUT", "clue": "Coach's pause button during a close game" }, { "word": "STEAL", "clue": "What a thief and a point guard both do" }] }`;
}

// ── Response parsing ────────────────────────────────────────────────────────

function parseResponse(text, config) {
    let jsonText = text.trim();
    const fenceMatch = jsonText.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) jsonText = fenceMatch[1].trim();

    const objMatch = jsonText.match(/\{[\s\S]*\}/);
    if (objMatch) jsonText = objMatch[0];

    const data = JSON.parse(jsonText);
    if (!data.words || !Array.isArray(data.words)) throw new Error('Missing words array');

    return data.words
        .filter(w => w.word && w.clue)
        .map(w => ({
            word: String(w.word).toUpperCase().replace(/[^A-Z]/g, ''),
            clue: String(w.clue).trim()
        }))
        .filter(w => w.word.length >= config.minLength && w.word.length <= config.maxLength);
}

// ── Main handler ────────────────────────────────────────────────────────────

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
        req.socket?.remoteAddress || 'unknown';
    if (isRateLimited(ip)) {
        return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'API key not configured.' });

    const { topic, difficulty = 'medium' } = req.body || {};

    if (!topic || typeof topic !== 'string' || !topic.trim()) {
        return res.status(400).json({ error: 'Topic is required.' });
    }

    const sanitizedTopic = topic.trim().slice(0, 100);
    const safeDifficulty = ['easy', 'medium', 'hard'].includes(difficulty) ? difficulty : 'medium';
    const config = DIFFICULTY_CONFIG[safeDifficulty];

    const client = new Anthropic({ apiKey });

    async function callClaude() {
        const message = await client.messages.create({
            model: 'claude-sonnet-4-5-20250929', // 4-6 alias ignores JSON instructions
            max_tokens: 1024,
            system: 'You are a crossword word list generator. Respond with ONLY a valid JSON object. Start with { and end with }. No markdown, no explanation.',
            messages: [{ role: 'user', content: buildPrompt(sanitizedTopic, safeDifficulty, config) }]
        });
        return parseResponse(message.content[0].text, config);
    }

    try {
        let words = await callClaude();

        // Retry once if too few words came back
        if (words.length < 5) {
            words = await callClaude();
        }

        if (words.length < 5) {
            return res.status(500).json({ error: 'Could not generate enough words. Try a different topic.' });
        }

        return res.status(200).json({ words, difficulty: safeDifficulty });

    } catch (err) {
        console.error('generate error:', err.message);
        if (err instanceof SyntaxError) {
            return res.status(500).json({ error: 'AI returned unparseable data. Please try again.' });
        }
        return res.status(500).json({ error: err.message || 'Failed to generate puzzle. Please try again.' });
    }
};
