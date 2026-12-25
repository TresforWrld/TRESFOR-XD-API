// API keys with daily limits. Storage: data/keys.json (gitignored) plus
// optional API_KEYS env JSON seed (for serverless/ephemeral disks).
// dailyLimit 0 = unlimited. Usage resets each UTC day.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const FILE = path.join(__dirname, '..', 'data', 'keys.json');
let keys = [];
try { keys = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { keys = []; }
try {
  for (const seed of JSON.parse(process.env.API_KEYS || '[]'))
    if (seed.key && !keys.some(k => k.key === seed.key))
      keys.push({ usedToday: 0, day: '', createdAt: 'env', ...seed });
} catch { /* bad API_KEYS JSON ignored */ }
const today = () => new Date().toISOString().slice(0, 10);
function save() {
  try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(keys, null, 2)); }
  catch { /* ephemeral disk (serverless): keys live in memory for this instance */ }
}
function find(key) {
  const k = keys.find(x => x.key === key);
  if (k && k.day !== today()) { k.day = today(); k.usedToday = 0; }
  return k;
}
module.exports = {
  get count() { return keys.length; },
  // returns {ok} or {ok:false,error,status}; consumes one use when ok
  consume(key) {
    if (!key) return { ok: false, status: 401, error: 'API key required (?apikey= or x-api-key header)' };
    const k = find(key);
    if (!k) return { ok: false, status: 403, error: 'invalid API key' };
    if (k.dailyLimit > 0 && k.usedToday >= k.dailyLimit)
      return { ok: false, status: 429, error: `daily limit reached (${k.dailyLimit}/day)` };
    k.usedToday++; save();
    return { ok: true, name: k.name, remaining: k.dailyLimit > 0 ? k.dailyLimit - k.usedToday : 'unlimited' };
  },
  create(name = 'key', dailyLimit = 100) {
    const entry = { key: 'txd_' + crypto.randomBytes(18).toString('hex'), name: String(name).slice(0, 60),
      dailyLimit: Math.max(0, Number(dailyLimit) || 0), usedToday: 0, day: today(),
      createdAt: new Date().toISOString() };
    keys.push(entry); save(); return entry;
  },
  list() { return keys.map(k => { find(k.key); return { ...k }; }); },
  revoke(key) { const n = keys.length; keys = keys.filter(k => k.key !== key); save(); return keys.length < n; }
};
