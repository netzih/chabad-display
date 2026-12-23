// Admin-managed settings (data/settings.json), layered over config.json.
// config.json = install-time setup (location, times, CiviCRM URL); settings.json = what the admin changes day to day.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
export const UPLOADS = path.join(DATA, 'uploads');
const FILE = path.join(DATA, 'settings.json');

export const SLIDE_TYPES = {
  events: 'Upcoming events (scrolling list)',
  spotlight: 'Event spotlights (flyers)',
  hayomyom: 'Hayom Yom',
  chabad: 'Chassidic calendar',
  holidays: 'Holidays ahead',
  announcements: 'Announcements',
  quotes: 'Quote of the day',
  learning: 'Daily study (as a slide)',
};

const DEFAULTS = {
  slides: { order: ['events', 'spotlight', 'hayomyom', 'chabad', 'holidays', 'announcements'], seconds: 15, spotlightSeconds: 20 },
  studyCard: true,
  events: {},          // id → { hidden, flyer: 'auto'|'off'|'/uploads/…', blurb }
  announcements: [],
  services: null,      // null = use config.json
  portrait: null,
  quotes: null,
};

let cache = { mtime: -1, data: null };

export function loadSettings() {
  let st = null;
  try { st = fs.statSync(FILE); } catch { /* not created yet */ }
  const mtime = st ? st.mtimeMs : 0;
  if (cache.mtime !== mtime) {
    let data = {};
    if (st) { try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { console.error('settings.json unreadable', e.message); } }
    cache = { mtime, data: { ...DEFAULTS, ...data, slides: { ...DEFAULTS.slides, ...(data.slides || {}) } } };
  }
  return cache.data;
}

export function saveSettings(next) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
  fs.renameSync(tmp, FILE);
  cache.mtime = -1;
  return loadSettings();
}

/** config.json with the admin's settings applied on top. */
export function effectiveConfig(cfg) {
  const s = loadSettings();
  return {
    ...cfg,
    slides: s.slides,
    studyCard: s.studyCard,
    eventSettings: s.events || {},
    announcements: s.announcements?.length ? s.announcements : (cfg.announcements || []),
    services: s.services || cfg.services || [],
    portrait: s.portrait ? { ...cfg.portrait, ...s.portrait } : cfg.portrait,
    quotes: s.quotes || cfg.quotes || [],
  };
}

/** A secret for signing admin sessions, created once and kept in data/. */
export function sessionSecret() {
  const f = path.join(DATA, '.session-secret');
  try { return fs.readFileSync(f, 'utf8').trim(); } catch { /* create */ }
  const s = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}
