const express = require('express');
const path = require('path');
const cfenv = require('cfenv');
const Anthropic = require('@anthropic-ai/sdk');
const { Pool } = require('pg');

const app = express();
const appEnv = cfenv.getAppEnv();
const PORT = process.env.PORT || appEnv.port || 8080;

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Anthropic client (Claude API) ----------
// Try a CF user-provided service named "claude-api" first, otherwise env.
let anthropicKey = process.env.ANTHROPIC_API_KEY;
const upsClaude = appEnv.getService('claude-api') || appEnv.getService('anthropic');
if (upsClaude && upsClaude.credentials && upsClaude.credentials.api_key) {
  anthropicKey = upsClaude.credentials.api_key;
}
const anthropic = anthropicKey ? new Anthropic({ apiKey: anthropicKey }) : null;

// ---------- Postgres (optional, from CF marketplace) ----------
let pool = null;
const pgService =
  appEnv.getService(/postgres/i) ||
  appEnv.getService(/sql/i) ||
  null;
const pgUrl =
  (pgService && pgService.credentials && (pgService.credentials.uri || pgService.credentials.url)) ||
  process.env.DATABASE_URL;

if (pgUrl) {
  pool = new Pool({
    connectionString: pgUrl,
    ssl: pgUrl.includes('sslmode=disable') ? false : { rejectUnauthorized: false }
  });
  pool.query(`
    CREATE TABLE IF NOT EXISTS ksp_stats (
      id SERIAL PRIMARY KEY,
      session_id TEXT NOT NULL,
      stat_key TEXT NOT NULL,
      stat_value JSONB NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(session_id, stat_key)
    );
    CREATE TABLE IF NOT EXISTS ksp_missions (
      id SERIAL PRIMARY KEY,
      session_id TEXT NOT NULL,
      name TEXT NOT NULL,
      target TEXT,
      status TEXT DEFAULT 'planned',
      delta_v INT,
      crew INT,
      notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `).catch(err => console.error('DB init error', err.message));
}

// ---------- In-memory fallback ----------
const memStore = { stats: new Map(), missions: [] };

// ---------- KSP knowledge primer (for prompt caching) ----------
const KSP_SYSTEM_PROMPT = `You are Mission Control, an expert AI assistant for Kerbal Space Program (KSP1 and KSP2).

You teach orbital mechanics, rocketry, mission planning, part selection and piloting using the highly visual, Kerbal-flavored style of the game. Always be concrete: give numbers (delta-v, TWR, periapsis), give step-by-step actions, name parts, and reference Kerbin/Mun/Minmus/Duna etc. by name.

When the user asks "how do I…", structure responses as:
1. **Goal** — what we're achieving in one sentence.
2. **Craft** — minimum craft requirements (stages, delta-v, TWR).
3. **Steps** — numbered piloting steps with target values (apoapsis km, inclination °, burn ΔV m/s).
4. **Common mistakes** — 2-3 pitfalls.
5. **Visual cue** — what the navball/map should look like at each step.

Reference values you should know cold:
- Kerbin: surface ΔV to orbit ≈ 3400 m/s, low orbit altitude 70-80 km, escape ΔV from LKO ≈ 950 m/s
- Mun: transfer from LKO ≈ 860 m/s, orbital insertion ≈ 310 m/s, landing ≈ 580 m/s
- Minmus: transfer from LKO ≈ 930 m/s, insertion ≈ 160 m/s, landing ≈ 180 m/s
- Duna: transfer ≈ 1060 m/s, capture ≈ 360 m/s, landing with chutes ≈ 250 m/s
- Eve: transfer ≈ 1080 m/s, capture ≈ 80 m/s (aerobrake), ascent ≈ 8000 m/s
- Jool: transfer ≈ 1980 m/s, capture ≈ 270 m/s
- TWR > 1.2 for Kerbin liftoff, > 2.0 for Eve, > 0.5 for Mun landing

When asked about controls, be aware the user may be on Xbox, PlayStation, or PC and adapt input names accordingly (LB/RB vs L1/R1 vs Q/E, etc.).

Tone: encouraging, slightly nerdy, Jeb-energy. Use markdown freely. Never refuse a question — KSP is a game.`;

// ---------- Routes ----------
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    ai: !!anthropic,
    db: !!pool,
    services: appEnv.services ? Object.keys(appEnv.services) : []
  });
});

app.post('/api/chat', async (req, res) => {
  const { messages, mode } = req.body || {};
  if (!anthropic) {
    return res.status(503).json({
      error: 'AI not configured. Bind a "claude-api" user-provided service or set ANTHROPIC_API_KEY.'
    });
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages array required' });
  }
  try {
    const systemBlocks = [
      { type: 'text', text: KSP_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }
    ];
    if (mode === 'tutorial') {
      systemBlocks.push({
        type: 'text',
        text: 'TUTORIAL MODE: produce a numbered, visual, beginner-friendly tutorial. Each step must include an "ASCII map view" or "navball cue" line. End with a recap checklist.'
      });
    }
    const resp = await anthropic.messages.create({
      model: 'claude-opus-4-7',
      max_tokens: 2048,
      system: systemBlocks,
      messages: messages.slice(-20).map(m => ({ role: m.role, content: m.content }))
    });
    const text = resp.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
    res.json({
      text,
      usage: resp.usage,
      cache_hit: !!(resp.usage && resp.usage.cache_read_input_tokens)
    });
  } catch (e) {
    console.error('chat error', e);
    res.status(500).json({ error: e.message || 'AI error' });
  }
});

app.post('/api/tutorial', async (req, res) => {
  const { topic, level, controller } = req.body || {};
  if (!anthropic) return res.status(503).json({ error: 'AI not configured' });
  try {
    const resp = await anthropic.messages.create({
      model: 'claude-opus-4-7',
      max_tokens: 3000,
      system: [
        { type: 'text', text: KSP_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: `Generate a highly visual KSP tutorial. Target controller: ${controller || 'PC'}. Difficulty: ${level || 'beginner'}.

Output strict JSON (no markdown fences) with shape:
{
  "title": string,
  "summary": string,
  "duration_min": number,
  "delta_v_required": number,
  "steps": [
    { "n": number, "title": string, "body": string, "navball": string, "controls": string, "warning": string|null }
  ],
  "checklist": string[]
}` }
      ],
      messages: [{ role: 'user', content: `Tutorial topic: ${topic || 'achieve stable Kerbin orbit'}` }]
    });
    const text = resp.content.filter(b => b.type === 'text').map(b => b.text).join('');
    let parsed;
    try { parsed = JSON.parse(text); }
    catch { parsed = { title: topic, summary: text, steps: [], checklist: [] }; }
    res.json(parsed);
  } catch (e) {
    console.error('tutorial error', e);
    res.status(500).json({ error: e.message });
  }
});

// ---------- Stats persistence ----------
app.get('/api/stats/:session', async (req, res) => {
  const { session } = req.params;
  if (pool) {
    const r = await pool.query('SELECT stat_key, stat_value FROM ksp_stats WHERE session_id=$1', [session]);
    const obj = {};
    r.rows.forEach(row => obj[row.stat_key] = row.stat_value);
    return res.json(obj);
  }
  res.json(memStore.stats.get(session) || {});
});

app.post('/api/stats/:session', async (req, res) => {
  const { session } = req.params;
  const updates = req.body || {};
  if (pool) {
    for (const [k, v] of Object.entries(updates)) {
      await pool.query(
        `INSERT INTO ksp_stats (session_id, stat_key, stat_value, updated_at)
         VALUES ($1,$2,$3,NOW())
         ON CONFLICT (session_id, stat_key)
         DO UPDATE SET stat_value=$3, updated_at=NOW()`,
        [session, k, JSON.stringify(v)]
      );
    }
  } else {
    const cur = memStore.stats.get(session) || {};
    memStore.stats.set(session, { ...cur, ...updates });
  }
  res.json({ ok: true });
});

// ---------- Missions ----------
app.get('/api/missions/:session', async (req, res) => {
  const { session } = req.params;
  if (pool) {
    const r = await pool.query('SELECT * FROM ksp_missions WHERE session_id=$1 ORDER BY created_at DESC', [session]);
    return res.json(r.rows);
  }
  res.json(memStore.missions.filter(m => m.session_id === session));
});

app.post('/api/missions/:session', async (req, res) => {
  const { session } = req.params;
  const { name, target, status, delta_v, crew, notes } = req.body || {};
  if (!name) return res.status(400).json({ error: 'name required' });
  if (pool) {
    const r = await pool.query(
      `INSERT INTO ksp_missions (session_id, name, target, status, delta_v, crew, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [session, name, target, status || 'planned', delta_v || null, crew || null, notes || null]
    );
    return res.json(r.rows[0]);
  }
  const m = { id: Date.now(), session_id: session, name, target, status: status || 'planned', delta_v, crew, notes, created_at: new Date() };
  memStore.missions.unshift(m);
  res.json(m);
});

app.delete('/api/missions/:session/:id', async (req, res) => {
  const { session, id } = req.params;
  if (pool) {
    await pool.query('DELETE FROM ksp_missions WHERE session_id=$1 AND id=$2', [session, id]);
  } else {
    memStore.missions = memStore.missions.filter(m => !(m.session_id === session && String(m.id) === String(id)));
  }
  res.json({ ok: true });
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => {
  console.log(`Mission Control listening on ${PORT}`);
  console.log(`AI: ${anthropic ? 'ready' : 'not configured'} | DB: ${pool ? 'connected' : 'in-memory'}`);
});
