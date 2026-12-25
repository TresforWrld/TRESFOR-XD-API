// TRESFOR-XD API resolvers — adapted from the TRESFOR-XD bot's proven
// sources (verified live 2026-12-25). Each resolver races several public
// backends; first success wins. No secrets in this file: env vars only.
const axios = require('axios');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const EMMY = (process.env.EMMY_API_BASE || 'https://apis.emmyhenztech.name.ng').replace(/\/+$/, '');
const http = (url, opts = {}) => axios.get(url, { timeout: 25000, headers: { 'User-Agent': UA }, ...opts });

// ---------- generic helpers ----------
function collectUrls(node, key = '', out = []) {
  if (typeof node === 'string') { if (/^https?:\/\//i.test(node.trim())) out.push({ url: node.trim().replace(/&amp;/g,'&'), key }); }
  else if (Array.isArray(node)) node.forEach((v, i) => collectUrls(v, `${key}[${i}]`, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) collectUrls(v, `${key}.${k}`, out);
  return out;
}
const BAD = /thumb|image|img|cover|artwork|avatar|poster|waveform|icon|logo/i;
function bestMediaUrl(payload, { audio = false } = {}) {
  const urls = collectUrls(payload).filter(u => !BAD.test(u.key) && !/\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(u.url));
  const score = u => {
    let s = 0; const k = u.key.toLowerCase(), v = u.url.toLowerCase();
    if (/download|dl|link/.test(k)) s += 3;
    if (audio ? /mp3|audio|m4a/.test(k + v) : /mp4|video|play|hd|nowatermark|no_watermark/.test(k + v)) s += 4;
    if (/googlevideo|cdn|savetube|savenow|tikwm|akamaized/.test(v)) s += 2;
    if (/youtube\.com\/watch|youtu\.be|instagram\.com\/(p|reel)|facebook\.com\/.*videos/.test(v)) s -= 10;
    return s;
  };
  urls.sort((a, b) => score(b) - score(a));
  return urls[0]?.url || '';
}
function deepTitle(payload, fallback = '') {
  const seen = new Set();
  const walk = n => {
    if (!n || typeof n !== 'object' || seen.has(n)) return '';
    seen.add(n);
    for (const k of ['title', 'name', 'desc', 'caption']) if (typeof n[k] === 'string' && n[k].trim()) return n[k].trim();
    for (const v of Object.values(n)) { const t = walk(v); if (t) return t; }
    return '';
  };
  return walk(payload) || fallback;
}
async function race(named) { // [[name, promise],...] first success, collect errors
  const errors = [];
  const wrapped = named.map(([name, p]) => Promise.resolve(p).then(
    v => ({ name, v }), e => { errors.push(`${name}: ${String(e.message || e).slice(0, 100)}`); throw e; }));
  try { const { name, v } = await Promise.any(wrapped); return { ...v, source: name }; }
  catch { throw new Error(errors.join(' | ') || 'all sources failed'); }
}
const ytId = url => (String(url).match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/) || [])[1] || '';

// ---------- YouTube search (public results page parse) ----------
async function youtubeSearch(q, limit = 10) {
  const { data } = await http('https://www.youtube.com/results', { params: { search_query: q }, timeout: 20000 });
  const ids = [...String(data).matchAll(/"videoId":"([\w-]{11})"/g)].map(m => m[1]);
  const titles = [...String(data).matchAll(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"\}\]/g)]
    .map(m => { try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; } });
  const seen = new Set(), out = [];
  ids.forEach((id, i) => {
    if (seen.has(id) || out.length >= limit) return; seen.add(id);
    out.push({ id, title: titles[out.length] || titles[i] || '', url: `https://www.youtube.com/watch?v=${id}`,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` });
  });
  if (!out.length) throw new Error('no YouTube results');
  return out;
}

// ---------- YouTube download sources ----------
async function emmyToolkit(url, mode) {
  const { data } = await http(`${EMMY}/api/ytoolkit`, { params: { url, mode }, timeout: 30000 });
  const dl = data?.result?.resolve?.data?.download_url;
  if (!dl) throw new Error(data?.error || 'ytoolkit: no link (daily cap?)');
  return { downloadUrl: dl, title: data?.result?.analyze?.data?.title || '' };
}
async function adeel(url, kind, quality) {
  const { data } = await http(`https://ytdl.adeelbaloch.dev/api/${kind}`,
    { params: kind === 'video' ? { url, quality: quality || '360' } : { url }, timeout: 60000 });
  const dl = data?.direct || data?.download_url;
  if (!data?.success || !dl) throw new Error(data?.error || 'adeel: no link');
  return { downloadUrl: dl, title: data.title || '', note: kind === 'audio' ? 'signed link, use promptly' : undefined };
}
async function abzAudio(url) {
  const { data } = await http('https://api-abztech.apps.mistral.run/download/ytmp3', { params: { url }, timeout: 60000 });
  const dl = data?.downloadUrl || data?.url || data?.download?.url;
  if (!dl) throw new Error('abz: no link');
  return { downloadUrl: dl, title: data.title || '' };
}
async function newwVideo(url, quality) {
  const { data } = await http('https://ytdl-neww.vercel.app/api/v2/ytmp4',
    { params: { url, quality: quality || '360' }, timeout: 30000 });
  const dl = data?.downloadUrl || data?.download_url || data?.url;
  if (!dl) throw new Error(data?.error || 'ytdl-neww: no link');
  return { downloadUrl: dl, title: data.title || '' };
}
async function emmyAio(url, kind) {
  const { data } = await http(`${EMMY}/api/aio-rapidapi`, { params: { url }, timeout: 45000 });
  const medias = (data?.result?.medias || []).filter(m => /^https?:\/\//.test(m.url || ''));
  let pick;
  if (kind === 'audio') {
    pick = medias.filter(m => m.type === 'audio' || /^audio\//.test(m.mimeType || ''))
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
  } else {
    pick = medias.filter(m => m.audioQuality && m.height > 0 && /avc1/.test(m.mimeType || ''))
      .sort((a, b) => Math.abs(a.height - 360) - Math.abs(b.height - 360))[0];
  }
  if (!pick) throw new Error('emmy-aio: no suitable stream');
  return { downloadUrl: pick.url, title: data?.result?.title || '',
    note: 'googlevideo link may be IP-bound; download promptly' };
}

async function youtube({ url, q, type = 'audio', quality = '360' }) {
  let title = '';
  if (!url && q) { const hit = (await youtubeSearch(q, 1))[0]; url = hit.url; title = hit.title; }
  if (!url) throw new Error('provide url or q');
  const id = ytId(url);
  const sources = type === 'video'
    ? [['emmy-ytoolkit', emmyToolkit(url, `video:${quality}`)],
       ['ytdl-neww', newwVideo(url, quality)],
       ['adeel', adeel(url, 'video', quality)],
       ['emmy-aio', emmyAio(url, 'video')]]
    : [['emmy-ytoolkit', emmyToolkit(url, 'audio:128')],
       ['adeel', adeel(url, 'audio')],
       ['abz-savetube', abzAudio(url)],
       ['emmy-aio', emmyAio(url, 'audio')]];
  const r = await race(sources);
  return { title: r.title || title, type, quality: type === 'video' ? quality : '128kbps',
    downloadUrl: r.downloadUrl, source: r.source, note: r.note,
    thumbnail: id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : undefined, url };
}

// ---------- TikTok / Instagram / Facebook ----------
async function tiktok(url) {
  const tikwm = async () => {
    const { data } = await axios.post('https://www.tikwm.com/api/',
      new URLSearchParams({ url, hd: '0' }).toString(),
      { timeout: 25000, headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' } });
    const d = data?.data; if (!d?.play) throw new Error('tikwm: no video');
    return { title: d.title || 'TikTok Video', downloadUrl: d.play, hdUrl: d.hdplay || undefined,
      audioUrl: d.music || undefined, thumbnail: d.cover || d.origin_cover };
  };
  const generic = (name, endpoint) => async () => {
    const { data } = await http(endpoint, { params: { url } });
    const dl = bestMediaUrl(data); if (!dl) throw new Error(`${name}: no media`);
    return { title: deepTitle(data, 'TikTok Video'), downloadUrl: dl };
  };
  return race([['tikwm', tikwm()],
    ['siputzx', generic('siputzx', 'https://api.siputzx.my.id/api/d/tiktok')()],
    ['tiklydown', generic('tiklydown', 'https://api.tiklydown.eu.org/api/download')()]]);
}
async function instagram(url) {
  const attempt = endpoint => async () => {
    const { data } = await http(endpoint, { params: { url }, timeout: 45000 });
    const urls = collectUrls(data).filter(u => !BAD.test(u.key));
    const media = [...new Set(urls.map(u => u.url))].filter(u => !/instagram\.com\/(p|reel)\//.test(u));
    if (!media.length) throw new Error('no media in response');
    return { title: deepTitle(data, 'Instagram media'), downloadUrl: media[0], media };
  };
  return race([['knightbot-igdl', attempt('https://knightbot-api.vercel.app/api/igdl')()],
    ['knightbot-igdl2', attempt('https://knightbot-api.vercel.app/api/download/igdl')()],
    ['emmy-aio', (async () => { const { data } = await http(`${EMMY}/api/aio-rapidapi`, { params: { url }, timeout: 45000 });
      const dl = bestMediaUrl(data); if (!dl) throw new Error('emmy-aio: no media');
      return { title: deepTitle(data, 'Instagram media'), downloadUrl: dl }; })()]]);
}
async function facebook(url) {
  const attempt = (name, endpoint) => async () => {
    const { data } = await http(endpoint, { params: { url }, timeout: 45000 });
    const dl = bestMediaUrl(data); if (!dl) throw new Error(`${name}: no media`);
    return { title: deepTitle(data, 'Facebook video'), downloadUrl: dl };
  };
  return race([['emmy-fbdown', attempt('emmy-fbdown', `${EMMY}/api/fbdown`)()],
    ['emmy-aio', attempt('emmy-aio', `${EMMY}/api/aio-rapidapi`)()],
    ['siputzx', attempt('siputzx', 'https://api.siputzx.my.id/api/d/fbdl')()],
    ['ryzendesu', attempt('ryzendesu', 'https://api.ryzendesu.vip/api/downloader/fbdl')()]]);
}

// ---------- Spotify (metadata + matched YouTube audio) ----------
async function spotify({ url, q }) {
  let term = q || '';
  if (url && !term) {
    try { const { data } = await http('https://open.spotify.com/oembed', { params: { url } }); term = data?.title || ''; }
    catch { /* fall through */ }
  }
  if (!term) throw new Error('provide q or a Spotify track url');
  const { data } = await http('https://itunes.apple.com/search', { params: { term, entity: 'song', limit: 1 } });
  const hit = data?.results?.[0];
  const title = hit ? `${hit.trackName} - ${hit.artistName}` : term;
  const audio = await youtube({ q: `${title} audio`, type: 'audio' });
  return { title, artist: hit?.artistName, thumbnail: hit?.artworkUrl100?.replace('100x100', '600x600'),
    downloadUrl: audio.downloadUrl, source: audio.source, note: audio.note };
}

// ---------- AI / lyrics / anime ----------
function aiText(payload) {
  const c = [payload?.result, payload?.answer, payload?.data, payload?.message, payload?.response];
  for (const v of c) {
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (v && typeof v === 'object') { const t = v.text || v.content || v.response || v.message; if (t) return String(t).trim(); }
  }
  return '';
}
async function ai(text, model = 'gpt') {
  const enc = encodeURIComponent(text);
  // Pollinations first (bot's older free backends are often dead/503);
  // bot backends kept as fallbacks.
  const earlyErrors = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data } = await http(`https://text.pollinations.ai/${enc}`, { timeout: 40000, responseType: 'text' });
      const answer = String(data || '').trim();
      if (answer && !/free limit|at its limit|SERVICE_UNAVAILABLE/i.test(answer))
        return { model, answer, source: 'pollinations' };
      earlyErrors.push('pollinations: rate-limited');
    } catch (e) { earlyErrors.push(`pollinations: ${e.message}`); }
    if (attempt === 0) await new Promise(r => setTimeout(r, 12000));
  }
  const urls = model === 'gemini'
    ? [`https://vapis.my.id/api/gemini?q=${enc}`,
       `https://api.siputzx.my.id/api/ai/gemini-pro?content=${enc}`,
       `https://api.ryzendesu.vip/api/ai/gemini?text=${enc}`,
       `https://zellapi.autos/ai/chatbot?text=${enc}`]
    : [`https://zellapi.autos/ai/chatbot?text=${enc}`,
       `https://vapis.my.id/api/gemini?q=${enc}`];
  const errors = [...earlyErrors];
  for (const u of urls) {
    try { const { data } = await http(u, { timeout: 30000 }); const answer = aiText(data);
      if (answer) return { model, answer, source: new URL(u).hostname };
      errors.push(`${new URL(u).hostname}: empty answer`); }
    catch (e) { errors.push(`${new URL(u).hostname}: ${e.message}`); }
  }
  throw new Error(errors.join(' | ') || 'AI backends failed');
}
async function lyrics(q) {
  const { data } = await http('https://lrclib.net/api/search', { params: { q } });
  const hits = (Array.isArray(data) ? data : []).filter(d => d.plainLyrics);
  const hit = hits.find(d => d.artistName && d.artistName.toLowerCase() !== String(d.trackName).toLowerCase()) || hits[0];
  if (!hit) throw new Error('lyrics not found');
  return { title: hit.trackName, artist: hit.artistName, album: hit.albumName, lyrics: hit.plainLyrics };
}
async function anime(category = 'waifu', type = 'sfw') {
  const cat = String(category).toLowerCase().replace(/[^a-z-]/g, '') || 'waifu';
  try {
    const { data } = await http(`https://api.waifu.pics/${type === 'nsfw' ? 'nsfw' : 'sfw'}/${cat}`);
    if (data?.url) return { category: cat, url: data.url, source: 'waifu.pics' };
  } catch { /* fallback below */ }
  const map = { waifu: 'waifu', neko: 'neko', shinobu: 'waifu', megumin: 'waifu', hug: 'hug', kiss: 'kiss', pat: 'pat', smile: 'smile', wave: 'wave', wink: 'wink', dance: 'dance' };
  const { data } = await http(`https://nekos.life/api/v2/img/${map[cat] || 'waifu'}`);
  if (!data?.url) throw new Error(`unknown category: ${cat}`);
  return { category: cat, url: data.url, source: 'nekos.life' };
}

module.exports = { youtube, youtubeSearch, tiktok, instagram, facebook, spotify, ai, lyrics, anime };
