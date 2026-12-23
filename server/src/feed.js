// Builds the single JSON feed every display client renders.
// All strings are pre-formatted here so thin clients (Roku) stay simple.
import {
  HDate, HebrewCalendar, Location, Zmanim, Locale, getSedra, flags, DailyLearning,
} from '@hebcal/core';
import '@hebcal/learning';
import fs from 'node:fs';
import path from 'node:path';
import { parseIcal, tzOffsetMinutes, zonedToDate } from './ical.js';
import QRCode from 'qrcode';
import { upcomingChabadDates, tehillimForDay, ALIYOT } from './chabad.js';

const DAY = 86400000;

function makeFormatters(tz) {
  const mk = (opts) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts });
  const time = mk({ hour: 'numeric', minute: '2-digit' });
  const day = mk({ weekday: 'short', month: 'short', day: 'numeric' });
  const longDay = mk({ weekday: 'long', month: 'long', day: 'numeric' });
  const full = mk({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const parts = mk({ year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' });
  return {
    time: (d) => time.format(d),
    day: (d) => day.format(d),
    longDay: (d) => longDay.format(d),
    full: (d) => full.format(d),
    // Civil Y/M/D in the display's zone as a local-midnight Date (what Hebcal expects).
    civil: (d) => {
      const p = Object.fromEntries(parts.formatToParts(d).map((x) => [x.type, x.value]));
      return new Date(+p.year, +p.month - 1, +p.day);
    },
  };
}

function relDays(n) {
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  return `In ${n} days`;
}

// ---------- events (CiviCRM iCal), cached ----------
let eventCache = { at: 0, items: [], error: null };

async function loadEvents(cfg) {
  const ttl = (cfg.events?.cacheMinutes ?? 10) * 60000;
  if (!cfg.events?.icalUrl) return [];
  if (Date.now() - eventCache.at < ttl) return eventCache.items;
  try {
    const res = await fetch(cfg.events.icalUrl, {
      headers: { 'User-Agent': 'chabad-display/1.0' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    eventCache = { at: Date.now(), items: parseIcal(await res.text(), cfg.location.tzid), error: null };
  } catch (e) {
    // Keep serving the last good copy; retry in a minute.
    eventCache = { ...eventCache, at: Date.now() - ttl + 60000, error: String(e.message || e) };
  }
  return eventCache.items;
}

// ---------- main ----------
export async function buildFeed(cfg, now = new Date()) {
  const tz = cfg.location.tzid;
  const f = makeFormatters(tz);
  const locale = cfg.times?.locale || 'ashkenazi';
  const shabbatWord = cfg.times?.shabbatWord || 'Shabbat';
  const loc = new Location(
    cfg.location.latitude, cfg.location.longitude, !!cfg.location.israel, tz,
    cfg.location.name, cfg.location.countryCode || 'US', undefined, cfg.location.elevation || 0,
  );

  const today = f.civil(now);
  const hdToday = new HDate(today);
  const zm = new Zmanim(loc, today, false);
  const sunset = zm.sunset();
  const afterSunset = now >= sunset;
  const hdShown = afterSunset ? hdToday.next() : hdToday;

  // ---- zmanim ----
  const tzeitDeg = cfg.times?.tzeitDegrees ?? 8.5;
  const zmanimDefs = [
    ['alos', 'Alos HaShachar', 'עלות השחר', zm.alotHaShachar()],
    ['netz', 'Sunrise', 'הנץ החמה', zm.sunrise()],
    ['shema', 'Latest Shema', 'סוף זמן ק״ש', zm.sofZmanShma()],
    ['tefillah', 'Latest Shacharis', 'סוף זמן תפילה', zm.sofZmanTfilla()],
    ['chatzos', 'Midday', 'חצות', zm.chatzot()],
    ['mincha', 'Earliest Mincha', 'מנחה גדולה', zm.minchaGedola()],
    ['shkiah', 'Sunset', 'שקיעה', sunset],
    ['tzeis', 'Nightfall', 'צאת הכוכבים', zm.tzeit(tzeitDeg)],
  ];
  const zmanim = zmanimDefs.map(([key, label, he, d]) => ({
    key, label, he, time: d && !isNaN(d) ? f.time(d) : '—', iso: d && !isNaN(d) ? d.toISOString() : null,
  }));

  // ---- Shabbat / Yom Tov window ----
  const cal = HebrewCalendar.calendar({
    start: new Date(today.getTime() - 3 * DAY),
    end: new Date(today.getTime() + 12 * DAY),
    location: loc,
    candlelighting: true,
    candleLightingMins: cfg.times?.candleLightingMinutes ?? 18,
    havdalahDeg: cfg.times?.havdalahDegrees ?? 8.5,
    sedrot: true,
    il: !!cfg.location.israel,
    omer: true,
    noModern: true,
  });
  const timed = cal.filter((e) => e.eventTime).sort((a, b) => a.eventTime - b.eventTime);
  const nextHavdalah = timed.find((e) => e.getDesc() === 'Havdalah' && e.eventTime > now);
  let shabbat = null;
  if (nextHavdalah) {
    // Walk back to the first candle lighting after the previous Havdalah.
    const idx = timed.indexOf(nextHavdalah);
    const candles = [];
    for (let i = idx - 1; i >= 0; i--) {
      const d = timed[i].getDesc();
      if (d === 'Havdalah') break;
      if (d === 'Candle lighting') candles.unshift(timed[i]);
    }
    const startAbs = candles.length ? candles[0].getDate().abs() : nextHavdalah.getDate().abs();
    const endAbs = nextHavdalah.getDate().abs();
    const within = cal.filter((e) => {
      const a = e.getDate().abs();
      return a > startAbs && a <= endAbs || (a === startAbs && !e.eventTime && (e.getFlags() & flags.CHAG));
    });
    const parsha = within.find((e) => e.getFlags() & flags.PARSHA_HASHAVUA);
    const chagim = [...new Set(within.filter((e) => !e.eventTime && (e.getFlags() & flags.CHAG)).map((e) => Locale.gettext(e.basename(), locale)))];
    const special = within.find((e) => e.getFlags() & flags.SPECIAL_SHABBAT);
    const isYomTov = chagim.length > 0;
    let title;
    if (isYomTov) title = chagim.join(' · ');
    else if (parsha) title = `${shabbatWord} ${parsha.render(locale)}`;
    else title = shabbatWord;
    const start = candles.length ? candles[0].eventTime : null;
    shabbat = {
      title,
      titleHe: parsha ? parsha.render('he-x-NoNikud') : '',
      subtitle: special ? special.render(locale)
        : (isYomTov && nextHavdalah.getDate().getDay() === 6 ? `with ${shabbatWord}` : ''),
      isYomTov,
      inProgress: !!start && now >= start,
      endLabel: isYomTov ? 'Yom Tov ends' : `${shabbatWord} ends`,
      candles: candles.map((c) => ({
        day: f.day(c.eventTime), longDay: f.longDay(c.eventTime), time: f.time(c.eventTime), iso: c.eventTime.toISOString(),
      })),
      havdalah: {
        day: f.day(nextHavdalah.eventTime), longDay: f.longDay(nextHavdalah.eventTime),
        time: f.time(nextHavdalah.eventTime), iso: nextHavdalah.eventTime.toISOString(),
      },
    };
  }

  // ---- notices: Chanukah tonight, fasts in the next day and a half, Omer ----
  const notices = [];
  const horizon = new Date(now.getTime() + 36 * 3600000);
  const todayKey = f.day(now);
  for (const e of timed) {
    const desc = e.getDesc();
    if (desc === 'Candle lighting' || desc === 'Havdalah') continue;
    if (e.getFlags() & flags.CHANUKAH_CANDLES) {
      if (f.day(e.eventTime) !== todayKey) continue;
      const n = parseInt((/(\d+)/.exec(desc) || [0, 1])[1], 10);
      const candles = `${n} candle${n === 1 ? '' : 's'}`;
      const dow = e.getDate().getDay();
      const when = dow === 5 ? 'before Shabbat candles' : dow === 6 ? 'after Havdalah' : 'tonight';
      notices.push({ text: `Chanukah \u00b7 light ${candles} ${when}`, time: '', day: '' });
      continue;
    }
    if (e.eventTime < now || e.eventTime > horizon) continue;
    let text = e.render(locale).replace(/:\s*\d{1,2}:\d{2}\s*[ap]m$/i, '');
    if (/^Fast (begins|ends)/.test(desc)) {
      const fast = cal.find((x) => !x.eventTime && !(x.getFlags() & flags.EREV) && (x.getFlags() & (flags.MAJOR_FAST | flags.MINOR_FAST))
        && Math.abs(x.getDate().abs() - e.getDate().abs()) <= 1);
      if (fast) text = `${fast.render(locale)} \u00b7 ${text.toLowerCase()}`;
    }
    notices.push({ text, time: f.time(e.eventTime), day: f.day(e.eventTime) });
  }
  const omer = cal.find((e) => (e.getFlags() & flags.OMER_COUNT) && e.getDate().abs() === hdShown.abs());
  if (omer) notices.push({ text: `${afterSunset ? 'Tonight' : 'Today'}: ${omer.render(locale)}`, time: '', day: '' });

  // ---- holidays (next ~4 months) ----
  const holCal = HebrewCalendar.calendar({
    start: today, end: new Date(today.getTime() + 150 * DAY), il: !!cfg.location.israel, noModern: true,
  });
  const holMask = flags.CHAG | flags.MINOR_HOLIDAY | flags.MAJOR_FAST | flags.MINOR_FAST
    | flags.ROSH_CHODESH | flags.SPECIAL_SHABBAT | flags.CHANUKAH_CANDLES;
  const seen = new Set();
  const holidays = [];
  for (const e of holCal) {
    const base = e.basename();
    const isChanukah = base === 'Chanukah';
    if (!(e.getFlags() & holMask)) continue;
    if (!isChanukah && (e.getFlags() & (flags.EREV | flags.CHOL_HAMOED))) continue;
    if (seen.has(base)) continue;
    seen.add(base);
    const g = e.getDate().greg();
    const days = e.getDate().abs() - hdToday.abs();
    holidays.push({
      title: isChanukah ? 'Chanukah \u00b7 first candle' : e.render(locale),
      he: isChanukah ? 'חנוכה' : e.render('he-x-NoNikud'),
      date: f.day(new Date(g.getFullYear(), g.getMonth(), g.getDate(), 12)),
      hebrewDate: e.getDate().render(locale, false),
      when: relDays(days),
      days,
    });
    if (holidays.length >= 7) break;
  }

  // ---- Chabad dates ----
  const chabad = upcomingChabadDates(hdShown, 5).map(({ entry, hd }) => {
    const days = hd.abs() - hdShown.abs();
    const g = hd.greg();
    return {
      title: entry.title, he: entry.he, note: entry.note,
      hebrewDate: hd.render(locale, false),
      date: f.day(new Date(g.getFullYear(), g.getMonth(), g.getDate(), 12)),
      when: relDays(days), days,
    };
  });

  // ---- daily study (Chitas, Rambam) by civil day ----
  const learning = [];
  {
    const weekday = today.getDay(); // 0 = Sunday
    const shabbos = hdToday.onOrAfter(6);
    let name = null;
    const m = hdToday.getMonth();
    const dd = hdToday.getDate();
    if (m === 7 && dd >= 15 && dd <= 23) name = 'Vezot Haberakhah';
    for (let i = 0, s = shabbos; !name && i < 4; i++, s = s.add(7, 'd')) {
      const r = getSedra(s.getFullYear(), !!cfg.location.israel).lookup(s);
      if (!r.chag && r.parsha && r.parsha.length) name = r.parsha.join('-');
    }
    if (name) {
      const pretty = name.split('-').map((p) => Locale.gettext(p, locale)).join('–');
      learning.push({ key: 'chumash', label: 'Chumash', short: 'Chumash', he: 'חומש', value: `${pretty} · ${ALIYOT[weekday]}` });
    }
    learning.push({ key: 'tehillim', label: 'Tehillim', short: 'Tehillim', he: 'תהלים', value: `Chapters ${tehillimForDay(hdToday)}` });
    const add = (key, calName, label, he, strip, short) => {
      try {
        const ev = DailyLearning.lookup(calName, hdToday);
        if (ev) {
          let v = ev.render(locale);
          if (strip) v = v.replace(strip, '');
          if (key === 'mitzvos') v = v.replace(/Positive Commandments?/, 'Positive').replace(/Negative Commandments?/, 'Negative');
          learning.push({ key, label, short: short || label, he, value: v });
        }
      } catch { /* schedule not available for this date */ }
    };
    add('tanya', 'tanyaYomi', 'Tanya', 'תניא', /^Tanya:\s*/, 'Tanya');
    add('rambam3', 'rambam3', 'Rambam · 3 chapters', 'ג׳ פרקים', null, 'Rambam 3');
    add('rambam1', 'rambam1', 'Rambam · 1 chapter', 'פרק א׳', null, 'Rambam 1');
    add('mitzvos', 'seferHaMitzvot', 'Sefer HaMitzvos', 'ספר המצוות', /^Day \d+:\s*/, 'Mitzvah');
  }

  // ---- recurring services + CiviCRM events ----
  const services = serviceOccurrences(cfg, now, today, tz);
  if (shabbat) {
    const from = shabbat.candles.length ? Date.parse(shabbat.candles[0].iso) : now.getTime();
    const to = Date.parse(shabbat.havdalah.iso);
    shabbat.services = services
      .filter((s) => s.start.getTime() >= from && s.start.getTime() <= to)
      .map((s) => ({ title: s.title, time: f.time(s.start), day: f.day(s.start), iso: s.start.toISOString() }));
  }

  const eventSettings = cfg.eventSettings || {};
  const upcoming = [...(await loadEvents(cfg)), ...services]
    .filter((e) => (e.end || new Date(e.start.getTime() + 2 * 3600000)) >= now)
    .sort((a, b) => a.start - b.start);
  const evs = [];
  for (const e of upcoming) {
    const es = eventSettings[e.id] || {};
    if (es.hidden) continue;
    if (evs.length >= (cfg.events?.max ?? 12)) break;
    const days = Math.round((f.civil(e.start) - today) / DAY);
    const flyer = flyerFor(e, es);
    evs.push({
      id: e.id,
      title: e.title,
      day: f.day(e.start),
      longDay: f.longDay(e.start),
      time: e.allDay ? 'All day' : f.time(e.start),
      location: (e.location || [])[0] || '',
      when: relDays(days),
      days,
      iso: e.start.toISOString(),
      recurring: !!e.recurring,
      flyer,
      blurb: flyer ? (es.blurb || autoBlurb(e)) : '',
      url: e.url || '',
      qr: flyer && e.url ? await qrSvg(e.url) : '',
    });
  }

  // ---- Hayom Yom (from a local file the organization is licensed to show) ----
  const hayomYom = loadHayomYom(cfg, hdToday, locale);

  return {
    version: 1,
    generatedAt: now.toISOString(),
    serverTime: now.getTime(),
    utcOffsetMinutes: tzOffsetMinutes(tz, now),
    org: cfg.org,
    portrait: cfg.portrait,
    location: { name: cfg.location.name, tzid: tz },
    today: {
      gregorian: f.full(now),
      hebrew: hdShown.render(locale, true),
      hebrewHe: hdShown.renderGematriya(true),
      afterSunset,
    },
    zmanim,
    shabbat,
    notices,
    holidays,
    chabad,
    learning,
    hayomYom,
    events: evs,
    eventsError: eventCache.error,
    announcements: (cfg.announcements || []).filter((a) => activeNow(a, now)),
    quotes: cfg.quotes || [],
    studyCard: cfg.studyCard !== false,
    slides: cfg.slides || { seconds: 15, order: ['events', 'spotlight', 'hayomyom', 'chabad', 'holidays', 'announcements'] },
  };
}

// Hayom Yom entries keyed by Hebrew date, e.g. { "Kislev 15": { "text": "…" } }.
// Chabad.org/Kehot hold the rights to the text, so it is only shown from a file you supply.
let hyCache = { file: null, mtime: 0, data: null };
function loadHayomYom(cfg, hd, locale) {
  const rel = cfg.hayomYom?.file || 'data/hayomyom.json';
  const file = path.isAbsolute(rel) ? rel : path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', rel);
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  if (hyCache.file !== file || hyCache.mtime !== st.mtimeMs) {
    try { hyCache = { file, mtime: st.mtimeMs, data: JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return null; }
  }
  const data = hyCache.data;
  const month = hd.getMonthName();
  const day = hd.getDate();
  const get = (k) => { const e = data[k]; return e ? (typeof e === 'string' ? { text: e } : e) : null; };
  const isLastDay = day === HDate.daysInMonth(hd.getMonth(), hd.getFullYear());
  const parts = [];
  if (month === 'Adar' && !get(`Adar ${day}`)) {
    // Regular year: the entries for Adar I and Adar II are both read each day of Adar
    // (Chabad.org, "What Is Chitas?"). On the last day (29th) Adar I 30 is read too.
    parts.push(get(`Adar I ${day}`));
    if (isLastDay) parts.push(get(`Adar I ${day + 1}`));
    parts.push(get(`Adar II ${day}`));
  } else {
    parts.push(get(`${month} ${day}`));
    // A 29-day month whose 30th has its own entry: read both on the last day, like Tehillim.
    if (isLastDay && day === 29) parts.push(get(`${month} 30`));
  }
  // Some 29th/30th pairs share one combined entry ("29-30"); never show the same text twice.
  const found = parts.filter((x, i) => x && parts.findIndex((y) => y && y.text === x.text) === i);
  if (!found.length) return null;
  const e = { text: found.map((x) => x.text).join('\n\n\u2726\n\n'), source: found[0].source };
  return {
    title: `Hayom Yom \u00b7 ${hd.render(locale, false)}`,
    text: e.text,
    source: e.source || cfg.hayomYom?.credit || '',
  };
}

// ---------- events helpers ----------
export function serviceOccurrences(cfg, now, today, tz) {
  const out = [];
  (cfg.services || []).forEach((svc, i) => {
    if (svc.hidden) return;
    const [hh, mm] = String(svc.time || '10:00').split(':').map(Number);
    for (let d = 0; d < 14; d++) {
      const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + d);
      if (day.getDay() !== +svc.weekday) continue;
      const start = zonedToDate(day.getFullYear(), day.getMonth() + 1, day.getDate(), hh, mm || 0, 0, tz);
      const end = new Date(start.getTime() + (svc.durationMinutes || 120) * 60000);
      if (end < now) continue;
      out.push({ id: `svc:${i}`, title: svc.title || 'Services', start, end,
        location: svc.location ? [svc.location] : [], recurring: true, text: svc.description || '' });
      break;
    }
  });
  return out;
}

/** Upcoming events with their detected flyers, for the admin screen (hidden ones included). */
export async function upcomingForAdmin(cfg, now = new Date()) {
  const tz = cfg.location.tzid;
  const f = makeFormatters(tz);
  const today = f.civil(now);
  const items = [...(await loadEvents(cfg)), ...serviceOccurrences(cfg, now, today, tz)]
    .filter((e) => (e.end || new Date(e.start.getTime() + 2 * 3600000)) >= now)
    .sort((a, b) => a.start - b.start);
  return items.map((e) => ({
    id: e.id, title: e.title, day: f.day(e.start), time: e.allDay ? 'All day' : f.time(e.start),
    location: (e.location || [])[0] || '', url: e.url || '', recurring: !!e.recurring,
    detectedFlyer: e.image || null, autoBlurb: autoBlurb(e),
  }));
}

function flyerFor(e, es) {
  if (es.flyer === 'off') return null;
  if (es.flyer && es.flyer !== 'auto') return es.flyer;
  return e.image || null;
}

// A short description for the spotlight: skip lines that repeat the title, date or address.
function autoBlurb(e) {
  const lines = String(e.text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const loc = (e.location || []).join(' ').toLowerCase();
  const title = e.title.toLowerCase();
  const dateLine = /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|shabbat)\b.*\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i;
  const keep = lines.filter((l, i) => {
    const low = l.toLowerCase();
    if (i < 2 && (low === title || (l.length < 70 && !/[.!?]$/.test(l) && i === 0))) return false;
    if (dateLine.test(l) && l.length < 120) return false;
    const loc0 = String((e.location || [])[0] || '').toLowerCase();
    if (loc0 && l.length < 120 && low.includes(loc0)) return false;
    if (loc && l.length < 90 && loc.includes(low.split(',')[0])) return false;
    if (/^questions\?|^call |email|@/i.test(l)) return false;
    return true;
  });
  let out = '';
  for (const l of keep) {
    if ((out + ' ' + l).length > 300) break;
    out = out ? `${out}\n${l}` : l;
  }
  return out || (keep[0] || '').slice(0, 280);
}

const qrCache = new Map();
async function qrSvg(url) {
  if (!qrCache.has(url)) {
    if (qrCache.size > 200) qrCache.clear();
    qrCache.set(url, await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#071226', light: '#ffffff' } }));
  }
  return qrCache.get(url);
}

function activeNow(a, now) {
  if (a.hidden) return false;
  if (a.start && now < new Date(a.start)) return false;
  if (a.end && now > new Date(`${a.end}T23:59:59`)) return false;
  return true;
}

// ---------- offline look-ahead ----------
// The feed for every moment the screen changes over the next couple of weeks (midnight, sunset,
// nightfall, candle lighting, Havdalah), so a TV that loses the server keeps advancing on its own.
// Repeated pieces are stored once: steps point into `parts` by index, events by id.
const DAY_PARTS = ['utcOffsetMinutes', 'today', 'zmanim', 'shabbat', 'notices', 'holidays', 'chabad', 'learning', 'hayomYom', 'announcements'];
let aheadCache = { key: '', at: 0, value: null };

export async function buildAhead(cfg, now = new Date(), days = 14) {
  const key = JSON.stringify(cfg);
  if (aheadCache.key === key && Date.now() - aheadCache.at < 20 * 60000) return aheadCache.value;
  const tz = cfg.location.tzid;
  const f = makeFormatters(tz);
  const end = now.getTime() + days * DAY;
  const parts = [];
  const partIndex = new Map();
  const events = {};
  const steps = [];
  let base = null;
  let t = now.getTime();
  while (t < end && steps.length < 200) {
    const feed = await buildFeed(cfg, new Date(t));
    if (!base) {
      base = { version: feed.version, org: feed.org, portrait: feed.portrait, location: feed.location,
        quotes: feed.quotes, studyCard: feed.studyCard, slides: feed.slides };
    }
    const step = { from: new Date(t).toISOString() };
    for (const k of DAY_PARTS) {
      const s = JSON.stringify(feed[k] ?? null);
      if (!partIndex.has(s)) { partIndex.set(s, parts.length); parts.push(feed[k] ?? null); }
      step[k] = partIndex.get(s);
    }
    step.events = feed.events.map((e) => {
      const { when, days: d, ...fixed } = e;
      events[e.id] = fixed;
      return [e.id, when, d];
    });
    steps.push(step);

    // Next moment anything on screen changes.
    const c = f.civil(new Date(t));
    const midnight = zonedToDate(c.getFullYear(), c.getMonth() + 1, c.getDate() + 1, 0, 0, 30, tz).getTime();
    const marks = [midnight];
    for (const z of feed.zmanim) if (z.iso && (z.key === 'shkiah' || z.key === 'tzeis')) marks.push(Date.parse(z.iso) + 30000);
    if (feed.shabbat) {
      for (const cd of feed.shabbat.candles) marks.push(Date.parse(cd.iso) + 30000);
      marks.push(Date.parse(feed.shabbat.havdalah.iso) + 30000);
    }
    const next = Math.min(...marks.filter((m) => m > t + 60000));
    if (!Number.isFinite(next)) break;
    t = next;
  }
  const value = { version: 1, generatedAt: now.toISOString(), until: new Date(end).toISOString(), base, events, parts, steps };
  aheadCache = { key, at: Date.now(), value };
  return value;
}
