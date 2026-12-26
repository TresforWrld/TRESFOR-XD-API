// TRESFOR-XD API v1 — by ANICADE TECH (Tresfor Wrld)
// Runs as a normal server (Render/panel/VPS: npm start) and as a Vercel
// serverless function (api/index.js exports this app).
const express = require('express');
const R = require('./resolvers');
const keys = require('./keys');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => { // CORS: bots/browsers anywhere may call it
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'x-api-key, x-master-key, content-type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS' });
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const CREATOR = 'TRESFOR-XD';
const ok = (res, result, extra = {}) => res.json({ status: true, creator: CREATOR, result, ...extra });
const fail = (res, status, error) => res.status(status).json({ status: false, creator: CREATOR, error: String(error) });
const started = Date.now();

// ---- per-IP rate limit ----
const hits = new Map();
const RATE = Number(process.env.RATE_LIMIT_PER_MIN || 120);
app.use('/api', (req, res, next) => {
  const ip = req.headers['x-forwarded-for']?.split(',')[0] || req.ip || 'unknown';
  const now = Date.now(), arr = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (arr.length >= RATE) return fail(res, 429, 'rate limit: too many requests per minute');
  arr.push(now); hits.set(ip, arr); next();
});

// ---- API key gate (status/list/admin handled separately) ----
const requireKey = () => process.env.REQUIRE_KEY === 'true' || keys.count > 0;
function gate(req, res, next) {
  if (!requireKey()) return next(); // open mode: no keys configured yet
  const verdict = keys.consume(req.query.apikey || req.headers['x-api-key']);
  if (!verdict.ok) return fail(res, verdict.status, verdict.error);
  res.set('X-Key-Remaining', String(verdict.remaining));
  next();
}

// ---- 1h result cache ----
const cache = new Map();
async function cached(name, params, fn) {
  const id = name + ':' + JSON.stringify(params);
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 3600e3) return { ...hit.value, cached: true };
  const value = await fn();
  cache.set(id, { at: Date.now(), value });
  return value;
}
const wrap = fn => async (req, res) => {
  try { ok(res, await fn(req)); }
  catch (e) { fail(res, 502, e.message || 'upstream failed'); }
};
const need = (req, ...names) => {
  for (const n of names) if (req.query[n]) return req.query[n];
  throw new Error(`missing parameter: ${names.join(' or ')}`);
};

// ---- catalog ----
const ENDPOINTS = [
  ['GET', '/api/status', 'API health', '/api/status'],
  ['GET', '/api/list', 'This catalog as JSON', '/api/list'],
  ['GET', '/api/youtube', 'YouTube audio/video download link (url or q, type=audio|video, quality=360)', '/api/youtube?q=shape+of+you&type=audio'],
  ['GET', '/api/ytdl', 'Alias of /api/youtube', '/api/ytdl?url=https://youtu.be/JGwWNGJdvx8&type=video'],
  ['GET', '/api/search', 'YouTube search (q)', '/api/search?q=nf+hope'],
  ['GET', '/api/tiktok', 'TikTok no-watermark video + audio (url)', '/api/tiktok?url=https://www.tiktok.com/@user/video/123'],
  ['GET', '/api/instagram', 'Instagram post/reel media (url)', '/api/instagram?url=https://www.instagram.com/reel/XXXX/'],
  ['GET', '/api/facebook', 'Facebook video download (url)', '/api/facebook?url=https://www.facebook.com/watch/?v=123'],
  ['GET', '/api/spotify', 'Song audio download (q or Spotify url)', '/api/spotify?q=shape+of+you'],
  ['GET', '/api/ai', 'AI chat (text, model=gpt|gemini)', '/api/ai?text=hello&model=gpt'],
  ['GET', '/api/lyrics', 'Song lyrics (q)', '/api/lyrics?q=shape+of+you'],
  ['GET', '/api/anime', 'Anime image (category=waifu|neko|shinobu|megumin|...)', '/api/anime?category=waifu'],
  ['GET', '/api/logo', 'Text logo image SVG (text, style=neon|gold|fire|ice)', '/api/logo?text=TRESFOR-XD&style=neon'],
  ['POST', '/api/admin/keys', 'ADMIN: create key {name,dailyLimit} (x-master-key header)', ''],
  ['GET', '/api/admin/keys', 'ADMIN: list keys + usage', ''],
  ['DELETE', '/api/admin/keys', 'ADMIN: revoke key {key}', '']
];

app.get('/api/status', (req, res) => ok(res, {
  name: 'TRESFOR-XD API', version: '1.0.0', uptimeSeconds: Math.floor((Date.now() - started) / 1000),
  keyMode: requireKey() ? 'api-key required' : 'open (no keys configured)',
  endpoints: ENDPOINTS.length, docs: '/docs'
}));
app.get('/api/list', (req, res) => ok(res, ENDPOINTS.map(([method, path, desc, example]) =>
  ({ method, path, description: desc, example: example || undefined }))));

// ---- data endpoints ----
const yt = wrap(req => cached('yt', req.query, () => R.youtube({
  url: req.query.url, q: req.query.q, type: req.query.type === 'video' ? 'video' : 'audio',
  quality: ['144', '240', '360', '480', '720'].includes(req.query.quality) ? req.query.quality : '360' })));
app.get('/api/youtube', gate, yt);
app.get('/api/ytdl', gate, yt);
app.get('/api/search', gate, wrap(req => cached('search', req.query, async () =>
  ({ query: need(req, 'q'), results: await R.youtubeSearch(req.query.q, Math.min(20, Number(req.query.limit) || 10)) }))));
app.get('/api/tiktok', gate, wrap(req => cached('tt', req.query, () => R.tiktok(need(req, 'url')))));
app.get('/api/instagram', gate, wrap(req => cached('ig', req.query, () => R.instagram(need(req, 'url')))));
app.get('/api/facebook', gate, wrap(req => cached('fb', req.query, () => R.facebook(need(req, 'url')))));
app.get('/api/spotify', gate, wrap(req => cached('sp', req.query, () => R.spotify({ url: req.query.url, q: req.query.q }))));
app.get('/api/ai', gate, wrap(req => R.ai(need(req, 'text', 'q'), req.query.model === 'gemini' ? 'gemini' : 'gpt')));
app.get('/api/lyrics', gate, wrap(req => cached('ly', req.query, () => R.lyrics(need(req, 'q')))));
app.get('/api/anime', gate, wrap(req => R.anime(req.query.category || 'waifu', req.query.type)));

// ---- logo: real SVG image, no canvas dependency ----
app.get('/api/logo', gate, (req, res) => {
  const text = String(req.query.text || 'TRESFOR-XD').slice(0, 24).replace(/[<>&"']/g, '');
  const styles = { neon: ['#00BFFF', '#0B1C2D'], gold: ['#C6A85C', '#0B1C2D'],
    fire: ['#FF6B00', '#1a0500'], ice: ['#BFEFFF', '#06283D'] };
  const [fg, bg] = styles[req.query.style] || styles.neon;
  const size = text.length > 14 ? 64 : text.length > 9 ? 84 : 110;
  res.type('image/svg+xml').send(
`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<defs><filter id="g" x="-40%" y="-40%" width="180%" height="180%">
<feGaussianBlur stdDeviation="14" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
</filter></defs>
<rect width="1200" height="630" fill="${bg}"/>
<rect x="36" y="36" width="1128" height="558" fill="none" stroke="${fg}" stroke-width="3" rx="24" opacity="0.6"/>
<text x="600" y="330" font-family="Arial Black,Arial,sans-serif" font-size="${size}" font-weight="900"
 fill="${fg}" text-anchor="middle" letter-spacing="4" filter="url(#g)">${text}</text>
<text x="600" y="410" font-family="Arial,sans-serif" font-size="30" fill="#F5F7FA" text-anchor="middle" letter-spacing="8">POWERED BY ANICADE TECH</text>
</svg>`);
});

// ---- admin: key management (MASTER_KEY env) ----
function admin(req, res, next) {
  const master = process.env.MASTER_KEY;
  if (!master) return fail(res, 503, 'MASTER_KEY env not set on server');
  if ((req.headers['x-master-key'] || req.query.master) !== master) return fail(res, 401, 'unauthorized: bad master key');
  next();
}
app.post('/api/admin/keys', admin, (req, res) =>
  ok(res, keys.create(req.body?.name || req.query.name, req.body?.dailyLimit ?? req.query.dailyLimit ?? 100)));
app.get('/api/admin/keys', admin, (req, res) => ok(res, keys.list()));
app.delete('/api/admin/keys', admin, (req, res) => {
  const key = req.body?.key || req.query.key;
  if (!key) return fail(res, 400, 'missing key');
  ok(res, { revoked: keys.revoke(key) });
});

// ---- docs landing page ----
function docsPage(req, res) {
  const rows = ENDPOINTS.map(([m, p, d, ex]) =>
    `<tr><td><span class="m">${m}</span></td><td><code>${p}</code><br><small>${d}</small></td>
     <td>${ex ? `<a href="${ex}" target="_blank">try it</a>` : '<small>master key</small>'}</td></tr>`).join('');
  res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>TRESFOR-XD API</title>
<style>body{margin:0;background:#0B1C2D;color:#F5F7FA;font-family:Arial,sans-serif}
.wrap{max-width:900px;margin:auto;padding:32px 18px}h1{color:#00BFFF;letter-spacing:3px;margin:0}
.sub{color:#C6A85C;letter-spacing:4px}table{width:100%;border-collapse:collapse;margin-top:24px}
td{padding:12px 8px;border-bottom:1px solid rgba(255,255,255,.08);vertical-align:top}
code{color:#00BFFF}.m{background:#00BFFF;color:#0B1C2D;font-weight:bold;padding:2px 8px;border-radius:6px;font-size:12px}
a{color:#C6A85C}small{color:#94A3B8}.note{background:rgba(0,191,255,.08);border:1px solid rgba(0,191,255,.3);
padding:14px;border-radius:12px;margin-top:24px}</style></head><body><div class="wrap">
<h1>TRESFOR-XD API</h1><p class="sub">POWERED BY ANICADE TECH</p>
<p>Downloader + AI API for WhatsApp bots and apps. All responses JSON:
<code>{status:true, creator:"TRESFOR-XD", result:{...}}</code></p>
<div class="note">API key: pass <code>?apikey=YOUR_KEY</code> or header <code>x-api-key</code>.
${requireKey() ? 'A key is required on this server.' : 'This server is in open mode (no keys configured yet).'}
Download links can be short-lived / IP-bound — fetch the file promptly, do not hotlink forever.</div>
<table>${rows}</table>
<p><small>© TRESFOR-XD • ANICADE TECH • <a href="https://anicadetech.web.app/bots">anicadetech.web.app/bots</a></small></p>
</div></body></html>`);
}
app.get('/', docsPage);
app.get('/docs', docsPage);
app.use((req, res) => fail(res, 404, 'not found — see /docs'));
app.use((err, req, res, next) => fail(res, 500, err.message));

module.exports = app;
