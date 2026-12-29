// שרת מקומי לפיתוח: מגיש את public ואת ה-API. באוויר אותו API רץ כפונקציה של Netlify.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { makeApi } from './api.js';
import { parseBody } from './body.js';

// טעינת .env פשוטה (בלי ספריות)
if (existsSync('.env')) for (const line of readFileSync('.env', 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

export async function createApp(db) {
  db ??= await openDb({ dataDir: process.env.PGLITE_DIR || 'data/pglite' });
  const api = makeApi(db);
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (url.pathname.startsWith('/api/')) {
      let body = null;
      try { body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : null; }
      catch (e) { res.writeHead(e.status || 400, { 'Content-Type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify({ error: e.message })); }
      const out = await api({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers, body, ip: req.socket.remoteAddress || '' });
      res.writeHead(out.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...out.headers });
      return res.end(out.json === undefined ? '' : JSON.stringify(out.json));
    }
    serveStatic(url.pathname, res);
  });
}

function readBody(req, limit = 6e6) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(Object.assign(new Error('הבקשה גדולה מדי'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(parseBody(Buffer.concat(chunks).toString('utf8'), req.headers['content-type'] || '')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function serveStatic(pathname, res) {
  let p = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  if (p.includes('..')) p = '';
  let file = join(PUBLIC, p);
  if (!p || !existsSync(file) || statSync(file).isDirectory()) file = join(PUBLIC, 'index.html');
  const ext = extname(file);
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' || file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=3600' });
  res.end(readFileSync(file));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = +process.env.PORT || 3000;
  (await createApp()).listen(port, () => console.log(`נובה – מערכת ניהול רצה על http://localhost:${port}`));
}
