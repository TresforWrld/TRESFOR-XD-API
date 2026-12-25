# TRESFOR-XD API

Custom downloader + AI API by **ANICADE TECH** (Tresfor Wrld) — the API behind
the TRESFOR-XD WhatsApp bot, open to other bots/apps with an API key.

Brand: navy `#0B1C2D` · cyan `#00BFFF` · gold `#C6A85C` · https://anicadetech.web.app/bots

Every response is JSON:

```json
{ "status": true, "creator": "TRESFOR-XD", "result": { } }
{ "status": false, "creator": "TRESFOR-XD", "error": "reason" }
```

## Endpoints

| Method | Path | Description | Example |
|---|---|---|---|
| GET | `/` or `/docs` | Branded docs page with try-it links | `/docs` |
| GET | `/api/status` | Health, version, key mode | `/api/status` |
| GET | `/api/list` | Endpoint catalog JSON | `/api/list` |
| GET | `/api/youtube` | YouTube audio/video download link. `url` **or** `q`, `type=audio\|video`, `quality=360` | `/api/youtube?q=shape+of+you&type=audio` |
| GET | `/api/ytdl` | Alias of `/api/youtube` | `/api/ytdl?url=https://youtu.be/JGwWNGJdvx8&type=video` |
| GET | `/api/search` | YouTube search (`q`, `limit`) | `/api/search?q=nf+hope` |
| GET | `/api/tiktok` | TikTok no-watermark video + audio (`url`) | `/api/tiktok?url=...` |
| GET | `/api/instagram` | Instagram post/reel media (`url`) | `/api/instagram?url=...` |
| GET | `/api/facebook` | Facebook video download (`url`) | `/api/facebook?url=...` |
| GET | `/api/spotify` | Song audio (`q` or Spotify track `url`) | `/api/spotify?q=shape+of+you` |
| GET | `/api/ai` | AI chat (`text`, `model=gpt\|gemini`) | `/api/ai?text=hello&model=gpt` |
| GET | `/api/lyrics` | Song lyrics (`q`) | `/api/lyrics?q=shape+of+you` |
| GET | `/api/anime` | Anime image (`category=waifu\|neko\|...`) | `/api/anime?category=waifu` |
| GET | `/api/logo` | Text logo image, SVG (`text`, `style=neon\|gold\|fire\|ice`) | `/api/logo?text=TRESFOR-XD&style=neon` |
| POST | `/api/admin/keys` | **Admin** create key `{name, dailyLimit}` | header `x-master-key` |
| GET | `/api/admin/keys` | **Admin** list keys + usage | header `x-master-key` |
| DELETE | `/api/admin/keys` | **Admin** revoke key `{key}` | header `x-master-key` |

Resolver results are cached in-memory for 1 hour. Per-IP rate limit:
`RATE_LIMIT_PER_MIN` (default 120).

## API keys (you control access)

1. Set env `MASTER_KEY` to a long random secret you invent (never commit it).
2. Create a key:
   ```bash
   curl -X POST https://YOUR-API/api/admin/keys \
     -H "x-master-key: YOUR_MASTER_KEY" -H "content-type: application/json" \
     -d '{"name":"my-bot","dailyLimit":0}'
   ```
   `dailyLimit: 0` = unlimited (use for your own bot); e.g. `100` for others.
3. Callers pass `?apikey=txd_...` or header `x-api-key: txd_...`.
   Usage counts per UTC day; over-limit returns HTTP 429.
4. List/revoke with GET/DELETE on `/api/admin/keys` (same master header).

Keys persist in `data/keys.json` (gitignored) on a normal server. On
serverless/ephemeral hosts, seed keys with env
`API_KEYS=[{"key":"txd_...","name":"my-bot","dailyLimit":0}]` instead —
admin-created keys there only live for that instance's lifetime.

**Open mode:** if no keys exist and `REQUIRE_KEY` is not `true`, endpoints
work without a key (local dev). Once any key exists (or `REQUIRE_KEY=true`),
a valid key is required. `/api/status`, `/api/list`, `/docs` are always public.

## Run locally

```bash
npm install
cp .env.example .env   # set MASTER_KEY
npm start              # http://localhost:3000/docs
```

Node >= 18. Dependencies: express + axios only.

## Deploy later — Render (free)

1. render.com → New → Blueprint → pick this repo (`render.yaml` included),
   or New Web Service: build `npm install --omit=dev`, start `npm start`.
2. Set env `MASTER_KEY` (secret) — `REQUIRE_KEY=true` is preset.
3. Deploy → `https://tresfor-xd-api.onrender.com/docs`

Free-tier caveats: sleeps after ~15 min idle (first call ~30–60s wake),
512MB RAM, ~5GB/month bandwidth. Return-links design keeps bandwidth low;
don't proxy big media through it.

## Deploy later — Vercel (free)

1. vercel.com → Add New Project → import this repo (`vercel.json` +
   `api/index.js` included, 60s function limit).
2. Set env `MASTER_KEY`, `REQUIRE_KEY=true`, and `API_KEYS` seed JSON.
3. Deploy → `https://tresfor-xd-api.vercel.app/docs`

Serverless caveats: no persistent disk (use `API_KEYS` seed), Hobby plan is
non-commercial per Vercel terms, long resolves must finish inside 60s.

## Honest limits

- This API races public resolver backends (the same class of sources other
  bot APIs use). Any single backend can die or rate-limit; racing + fallbacks
  + 1h cache is the mitigation, not a guarantee.
- One backend (Emmy ytoolkit) caps ~2 free downloads/day per egress IP, then
  fails fast — it's a racer, never the only source.
- Some returned links (googlevideo, signed CDN) are short-lived and/or
  IP-bound. Download the file promptly server-side; don't store/hotlink them.
- Respect copyright and each platform's terms; this is a resolver for
  content you have the right to download.

© TRESFOR-XD • ANICADE TECH
