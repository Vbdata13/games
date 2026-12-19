// Vercel Serverless Function — proxies requests to Claude API
// The ANTHROPIC_API_KEY is stored as an environment variable in Vercel (never exposed to the browser)

// ═══════════════════════════════════════════
//  RATE LIMITING & ABUSE PROTECTION
// ═══════════════════════════════════════════

// In-memory rate limit store (resets when the serverless function cold-starts,
// but that's fine — it still blocks rapid-fire abuse within a warm instance)
const ipRequestLog = {};
const comboCache = new Map();
const COMMON_COMBOS = {"fire+water":{name:"Steam",emoji:"♨️"},"earth+water":{name:"Mud",emoji:"🟤"},"air+fire":{name:"Smoke",emoji:"💨"},"earth+fire":{name:"Lava",emoji:"🌋"},"air+water":{name:"Rain",emoji:"🌧️"}}; // { ip: [timestamp, timestamp, ...] }
let globalDailyCount = 0;
let globalDayKey = "";

const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute window
const RATE_LIMIT_MAX_PER_WINDOW = 10;    // Max 10 requests per IP per minute
const DAILY_GLOBAL_CAP = 1000;           // Max 1000 total API calls per day (across all users)

// Allowed origins — only your real site can call this endpoint
const ALLOWED_ORIGINS = [
    "https://daily-discovery-beta.vercel.app",
    "http://localhost:3000",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
];

function getClientIP(req) {
    return req.headers["x-forwarded-for"]?.split(",")[0]?.trim()
        || req.headers["x-real-ip"]
        || req.socket?.remoteAddress
        || "unknown";
}

function getTodayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function isRateLimited(ip) {
    const now = Date.now();
    if (!ipRequestLog[ip]) ipRequestLog[ip] = [];

    // Remove entries outside the window
    ipRequestLog[ip] = ipRequestLog[ip].filter(t => now - t < RATE_LIMIT_WINDOW_MS);

    if (ipRequestLog[ip].length >= RATE_LIMIT_MAX_PER_WINDOW) {
        return true;
    }

    ipRequestLog[ip].push(now);
    return false;
}

function isDailyCapped() {
    const today = getTodayKey();
    if (globalDayKey !== today) {
        // New day — reset counter
        globalDayKey = today;
        globalDailyCount = 0;
    }
    globalDailyCount++;
    return globalDailyCount > DAILY_GLOBAL_CAP;
}

// Clean up old IPs every 5 minutes to prevent memory leaks
setInterval(() => {
    const now = Date.now();
    for (const ip in ipRequestLog) {
        ipRequestLog[ip] = ipRequestLog[ip].filter(t => now - t < RATE_LIMIT_WINDOW_MS);
        if (ipRequestLog[ip].length === 0) delete ipRequestLog[ip];
    }
}, 5 * 60 * 1000);


// ═══════════════════════════════════════════
//  MAIN HANDLER
// ═══════════════════════════════════════════
module.exports = async function handler(req, res) {
    // ── CORS: Only allow your site ──
    const origin = req.headers.origin || req.headers.referer || "";
    const isAllowed = ALLOWED_ORIGINS.some(o => origin.startsWith(o));

    // Set CORS headers
    if (isAllowed) {
        res.setHeader("Access-Control-Allow-Origin", origin);
    }
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    // Handle preflight
    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    // Only allow POST
    if (req.method !== "POST") {
        return res.status(405).json({ error: "Method not allowed" });
    }

    // ── Origin check ──
    if (!isAllowed && origin) {
        return res.status(403).json({ error: "Forbidden: unauthorized origin." });
    }

    // ── Rate limit per IP ──
    const clientIP = getClientIP(req);
    if (isRateLimited(clientIP)) {
        return res.status(429).json({
            error: "Too many requests. Please wait a moment before combining again."
        });
    }

    // ── Daily global cap ──
    if (isDailyCapped()) {
        return res.status(429).json({
            error: "Daily limit reached. The game resets tomorrow — come back then!"
        });
    }

    // ── API key check ──
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
        return res.status(500).json({ error: "API key not configured on server." });
    }

    try {
        const { element1, element2 } = req.body;

        if (!element1 || !element2) {
            return res.status(400).json({ error: "Missing element1 or element2" });
        }

        // Sanitize inputs — max 50 chars each, strip anything sketchy
        const clean1 = String(element1).slice(0, 50).trim();
        const clean2 = String(element2).slice(0, 50).trim();

        if (!clean1 || !clean2) {
            return res.status(400).json({ error: "Invalid element names." });
        }
        const cacheKey = [clean1.toLowerCase(), clean2.toLowerCase()].sort().join("+");
        if (COMMON_COMBOS[cacheKey]) return res.status(200).json(COMMON_COMBOS[cacheKey]);
        if (comboCache.has(cacheKey)) return res.status(200).json(comboCache.get(cacheKey));

        const systemPrompt = `You are the engine for an alchemy combination game (like "Infinite Craft").
The player combines two elements to discover a new one.

Rules:
- Return a single NEW element that is the logical or creative result of combining the two inputs.
- The result should feel intuitive, clever, or fun.
- Return a relevant emoji for the result. Use the most iconic/recognizable emoji for the concept.
- Keep the element name to 1-2 words.
- Be consistent: the same two inputs should always produce the same output.
- Do NOT return either of the input elements.
- Respond ONLY with JSON in this exact format: {"name": "ElementName", "emoji": "🔮"}
- No markdown, no explanation, ONLY the JSON object.

For reference, here are canonical emoji mappings you MUST use if the result matches:
Steam=♨️, Lava=🌋, Storm=⛈️, Mud=🟤, Dust=💨, Ice=🧊, Lightning=⚡, Volcano=🌋, Rain=🌧️, Glass=🪟, Plant=🌱, Metal=⚙️, Cloud=☁️, Sand=🏖️`;

        const response = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-api-key": apiKey,
                "anthropic-version": "2023-06-01",
            },
            body: JSON.stringify({
                model: process.env.CLAUDE_MODEL || "claude-haiku-5-5",
                max_tokens: 100,
                system: systemPrompt,
                messages: [{ role: "user", content: `Combine: ${clean1} + ${clean2}` }],
            }),
        });

        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            return res.status(response.status).json({
                error: "The alchemy engine is busy. Please try again in a moment.",
            });
        }

        const data = await response.json();
        const text = data.content?.[0]?.text;

        if (!text) {
            return res.status(500).json({ error: "No response from Claude." });
        }

        // Parse JSON from response
        const cleaned = text.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
        const result = JSON.parse(cleaned);

        if (!result.name || !result.emoji) {
            return res.status(500).json({ error: "Invalid response format from Claude." });
        }

        const out = { name: result.name.trim(), emoji: result.emoji.trim() };
        comboCache.set(cacheKey, out);
        return res.status(200).json(out);
    } catch (err) {
        return res.status(500).json({ error: "Something went wrong combining those. Please try again." });
    }
}
