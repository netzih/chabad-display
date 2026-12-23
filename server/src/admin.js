// Admin site: /admin (page) and /admin/api/* (JSON). One shared password from ADMIN_PASSWORD.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadSettings, saveSettings, sessionSecret, effectiveConfig, SLIDE_TYPES, UPLOADS } from './settings.js';
import { upcomingForAdmin } from './feed.js';

const COOKIE = 'cd_admin';
const SESSION_DAYS = 30;
const MAX_UPLOAD = 15 * 1024 * 1024;
const fails = new Map(); // ip → { n, until }

function json(res, code, body, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

function clientIp(req) {
  return String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
}

function sign(value) {
  return crypto.createHmac('sha256', sessionSecret()).update(value).digest('base64url');
}

function isAuthed(req) {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.cookie || '');
  if (!m) return false;
  const [exp, sig] = decodeURIComponent(m[1]).split('.');
  if (!exp || !sig || +exp < Date.now()) return false;
  const want = sign(exp);
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// ---------- validation ----------
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max).trim() : '');
const upload = (v) => (typeof v === 'string' && /^\/uploads\/[a-f0-9]{24}\.(jpg|png|webp)$/.test(v) ? v : '');
const date = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
const clamp = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d);

function clean(input) {
  const s = {};
  const sl = input.slides || {};
  s.slides = {
    order: (Array.isArray(sl.order) ? sl.order : []).filter((k, i, a) => SLIDE_TYPES[k] && a.indexOf(k) === i),
    seconds: clamp(sl.seconds, 5, 120, 15),
    spotlightSeconds: clamp(sl.spotlightSeconds, 5, 120, 20),
  };
  s.studyCard = input.studyCard !== false;
  s.events = {};
  for (const [id, e] of Object.entries(input.events || {}).slice(0, 500)) {
    if (!/^[\w:.-]{1,100}$/.test(id) || !e || typeof e !== 'object') continue;
    const flyer = e.flyer === 'off' ? 'off' : (upload(e.flyer) || 'auto');
    const v = { hidden: !!e.hidden, flyer, blurb: str(e.blurb, 600) };
    if (v.hidden || v.flyer !== 'auto' || v.blurb) s.events[id] = v;
  }
  s.announcements = (Array.isArray(input.announcements) ? input.announcements : []).slice(0, 30).map((a) => ({
    title: str(a.title, 120), body: str(a.body, 800), image: upload(a.image),
    start: date(a.start), end: date(a.end), hidden: !!a.hidden,
  })).filter((a) => a.title || a.body || a.image);
  s.services = (Array.isArray(input.services) ? input.services : []).slice(0, 12).map((v) => ({
    title: str(v.title, 80) || 'Services', weekday: clamp(v.weekday, 0, 6, 6),
    time: /^\d{1,2}:\d{2}$/.test(v.time || '') ? v.time : '10:00',
    durationMinutes: clamp(v.durationMinutes, 15, 600, 120), location: str(v.location, 120), hidden: !!v.hidden,
  }));
  const p = input.portrait || {};
  s.portrait = { image: upload(p.image) || 'img/rebbe.jpg', caption: str(p.caption, 80), subcaption: str(p.subcaption, 120) };
  return s;
}

// ---------- routes ----------
export async function handleAdmin(req, res, url, ctx) {
  const p = url.pathname;
  if (p === '/admin' || p === '/admin/') {
    const ver = (f) => { try { return Math.floor(fs.statSync(path.join(ctx.web, 'admin', f)).mtimeMs).toString(36); } catch { return '0'; } };
    const html = fs.readFileSync(path.join(ctx.web, 'admin', 'index.html'), 'utf8')
      .replace(/"\/admin\/(admin\.(?:js|css))"/g, (m, f) => `"/admin/${f}?v=${ver(f)}"`);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
    res.end(html);
    return true;
  }
  if (!p.startsWith('/admin/api/')) return false;

  const password = process.env.ADMIN_PASSWORD || '';
  if (!password) { json(res, 503, { error: 'Admin is turned off: set ADMIN_PASSWORD on the server.' }); return true; }
  // Mutations must carry our header (blocks cross-site form posts).
  if (req.method !== 'GET' && req.headers['x-admin'] !== '1') { json(res, 403, { error: 'forbidden' }); return true; }

  if (p === '/admin/api/login' && req.method === 'POST') {
    const ip = clientIp(req);
    const f = fails.get(ip);
    if (f && f.n >= 8 && f.until > Date.now()) { json(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' }); return true; }
    let body = {};
    try { body = JSON.parse((await readBody(req, 4096)).toString('utf8')); } catch { /* empty */ }
    const a = crypto.createHash('sha256').update(String(body.password || '')).digest();
    const b = crypto.createHash('sha256').update(password).digest();
    if (!crypto.timingSafeEqual(a, b)) {
      const n = (f && f.until > Date.now() ? f.n : 0) + 1;
      fails.set(ip, { n, until: Date.now() + 15 * 60000 });
      json(res, 401, { error: 'Wrong password.' });
      return true;
    }
    fails.delete(ip);
    const exp = String(Date.now() + SESSION_DAYS * 86400000);
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    json(res, 200, { ok: true }, {
      'Set-Cookie': `${COOKIE}=${encodeURIComponent(`${exp}.${sign(exp)}`)}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}${secure}`,
    });
    return true;
  }
  if (p === '/admin/api/logout' && req.method === 'POST') {
    json(res, 200, { ok: true }, { 'Set-Cookie': `${COOKIE}=; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=0` });
    return true;
  }

  if (!isAuthed(req)) { json(res, 401, { error: 'login' }); return true; }

  if (p === '/admin/api/state' && req.method === 'GET') {
    const cfg = effectiveConfig(ctx.loadConfig());
    const settings = loadSettings();
    json(res, 200, {
      settings: {
        ...settings,
        services: settings.services || cfg.services,
        portrait: { image: cfg.portrait?.image, caption: cfg.portrait?.caption, subcaption: cfg.portrait?.subcaption },
      },
      events: await upcomingForAdmin(cfg),
      slideTypes: SLIDE_TYPES,
      org: cfg.org,
    });
    return true;
  }

  if (p === '/admin/api/settings' && req.method === 'PUT') {
    let body;
    try { body = JSON.parse((await readBody(req, 512 * 1024)).toString('utf8')); } catch { json(res, 400, { error: 'bad json' }); return true; }
    saveSettings(clean(body));
    json(res, 200, { ok: true });
    return true;
  }

  if (p === '/admin/api/upload' && req.method === 'POST') {
    let buf;
    try { buf = await readBody(req, MAX_UPLOAD); } catch (e) { json(res, e.code === 413 ? 413 : 400, { error: e.code === 413 ? 'Image is larger than 15 MB.' : 'upload failed' }); return true; }
    const ext = buf[0] === 0xff && buf[1] === 0xd8 ? 'jpg'
      : buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png'
        : buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP' ? 'webp' : null;
    if (!ext) { json(res, 415, { error: 'Please upload a JPG, PNG or WebP image.' }); return true; }
    fs.mkdirSync(UPLOADS, { recursive: true });
    const name = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS, name), buf);
    json(res, 200, { url: `/uploads/${name}` });
    return true;
  }

  json(res, 404, { error: 'not found' });
  return true;
}

/** Public, immutable files under /uploads/. */
export function serveUpload(res, url) {
  const m = /^\/uploads\/([a-f0-9]{24}\.(jpg|png|webp))$/.exec(url.pathname);
  if (!m) return false;
  const file = path.join(UPLOADS, m[1]);
  fs.stat(file, (err, st) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, {
      'Content-Type': { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[m[2]],
      'Content-Length': st.size, 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*',
    });
    fs.createReadStream(file).pipe(res);
  });
  return true;
}
