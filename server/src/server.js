// Tiny HTTP server: static display files + /api/feed.json. No framework.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFeed, buildAhead } from './feed.js';
import { effectiveConfig } from './settings.js';
import { handleAdmin, serveUpload } from './admin.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const WEB = process.env.WEB_DIR || path.resolve(ROOT, '..', 'web');
const CONFIG = process.env.CONFIG || path.join(ROOT, 'config.json');
const PORT = +(process.env.PORT || 8080);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

function loadConfig() {
  const file = fs.existsSync(CONFIG) ? CONFIG : path.join(ROOT, 'config.example.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function send(res, code, body, headers = {}) {
  res.writeHead(code, { 'Access-Control-Allow-Origin': '*', ...headers });
  res.end(body);
}

// Cache-busting: every asset URL carries its file's mtime, so Cloudflare/browser caches never serve old code.
function version(rel) {
  try { return Math.floor(fs.statSync(path.join(WEB, rel)).mtimeMs).toString(36); } catch { return '0'; }
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url.replace(/^\/+/, '/'), 'http://x'); } catch { return send(res, 400, 'bad request'); }
  try {
    if (url.pathname === '/api/feed.json') {
      const at = url.searchParams.get('at');
      const now = at ? new Date(at) : new Date();
      if (isNaN(now)) return send(res, 400, 'bad "at"');
      const feed = await buildFeed(effectiveConfig(loadConfig()), now);
      if (feed.portrait?.image && !/^[a-z]+:|\?|^\/uploads\//.test(feed.portrait.image)) {
        feed.portrait.image += '?v=' + version(feed.portrait.image);
      }
      return send(res, 200, JSON.stringify(feed), {
        'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store',
      });
    }
    if (url.pathname === '/api/ahead.json') {
      const ahead = await buildAhead(effectiveConfig(loadConfig()), new Date());
      return send(res, 200, JSON.stringify(ahead), { 'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store' });
    }
    if (url.pathname === '/healthz') return send(res, 200, 'ok');
    // Lets the TV apps confirm an address really is a display server before saving it.
    if (url.pathname === '/api/info') {
      const cfg = effectiveConfig(loadConfig());
      return send(res, 200, JSON.stringify({ app: 'chabad-display', org: cfg.org?.name || '', place: cfg.location?.name || '' }), {
        'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store',
      });
    }
    if (url.pathname.startsWith('/admin')) {
      if (await handleAdmin(req, res, url, { web: WEB, loadConfig })) return;
    }
    if (url.pathname.startsWith('/uploads/')) {
      if (serveUpload(res, url)) return;
      return send(res, 404, 'not found');
    }

    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'bad request'); }
    if (rel.endsWith('/')) rel += 'index.html';
    if (rel === '/index.html') {
      const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8')
        .replace(/(src|href)="(app\.js|style\.css)"/g, (m, attr, f) => `${attr}="${f}?v=${version(f)}"`);
      return send(res, 200, html, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' });
    }
    const file = path.resolve(WEB, '.' + rel);
    if (!file.startsWith(WEB + path.sep)) return send(res, 403, 'forbidden');
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return send(res, 404, 'not found');
      const ext = path.extname(file).toLowerCase();
      // Versioned URLs (?v=) and fonts can be cached for a long time; everything else revalidates.
      const long = url.searchParams.has('v') || /\.(woff2?)$/.test(ext);
      res.writeHead(200, {
        'Content-Type': TYPES[ext] || 'application/octet-stream',
        'Content-Length': st.size,
        'Cache-Control': long ? 'public, max-age=31536000, immutable' : 'no-cache',
        'Access-Control-Allow-Origin': '*',
      });
      fs.createReadStream(file).pipe(res);
    });
  } catch (e) {
    console.error(e);
    send(res, 500, 'error');
  }
});

process.on('uncaughtException', (e) => console.error('uncaught', e));
process.on('unhandledRejection', (e) => console.error('unhandled', e));

server.listen(PORT, () => console.log(`chabad-display on :${PORT} (web ${WEB})`));
