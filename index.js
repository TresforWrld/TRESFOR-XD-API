// Long-running server entry (Render / panel / VPS). Vercel uses api/index.js.
const app = require('./src/app');
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`TRESFOR-XD API listening on :${PORT} — docs at /docs`));
