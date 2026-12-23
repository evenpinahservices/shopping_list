// Local server: serves public/ and the same API handler Vercel runs.
// Uses a local PGlite database in ./.local-db unless DATABASE_URL is set.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import itemsHandler from '../api/items.js';
import feedbackHandler from '../api/feedback.js';
import voiceListHandler from '../api/voice-list.js';

process.env.HOUSEHOLD_PASSCODE ??= '1234';
const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.resolve('public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json',
};

http
  .createServer((req, res) => {
    if (req.url.startsWith('/api/items')) return itemsHandler(req, res);
    if (req.url.startsWith('/api/feedback')) return feedbackHandler(req, res);
    if (req.url.startsWith('/api/voice-list')) return voiceListHandler(req, res);
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(ROOT, pathname === '/' ? 'index.html' : pathname);
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) file = path.join(ROOT, 'index.html');
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  })
  .listen(PORT, () => {
    console.log(`Shopping list running at http://localhost:${PORT}  (passcode: ${process.env.HOUSEHOLD_PASSCODE})`);
  });
