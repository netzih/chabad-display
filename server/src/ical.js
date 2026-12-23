// Minimal iCalendar (RFC 5545) reader for CiviCRM's public event feed.
// Only what the display needs: SUMMARY, DTSTART, DTEND, LOCATION, URL.

function unfold(text) {
  return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}

function unescapeText(v) {
  return v
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

// Offset in minutes of `tzid` at the given UTC instant.
function tzOffsetMinutes(tzid, date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tzid, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}

// Wall-clock time in a zone → UTC Date.
function zonedToDate(y, mo, d, h, mi, s, tzid) {
  const guess = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  const off1 = tzOffsetMinutes(tzid, guess);
  const first = new Date(guess.getTime() - off1 * 60000);
  const off2 = tzOffsetMinutes(tzid, first);
  return off1 === off2 ? first : new Date(guess.getTime() - off2 * 60000);
}

function parseDate(params, value, defaultTz) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h = '00', mi = '00', s = '00', z] = m;
  const allDay = !m[4];
  if (z) return { date: new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)), allDay };
  const tz = (params.TZID || defaultTz || 'UTC').replace(/^"|"$/g, '');
  return { date: zonedToDate(+y, +mo, +d, +h, +mi, +s, tz), allDay };
}

export function parseIcal(text, defaultTz) {
  const lines = unfold(text).split('\n');
  const events = [];
  let cur = null;
  let calTz = defaultTz;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') { if (cur) events.push(cur); cur = null; continue; }
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const head = line.slice(0, idx);
    const value = line.slice(idx + 1);
    const [name, ...paramParts] = head.split(';');
    const params = Object.fromEntries(paramParts.map((p) => p.split('=')));
    if (!cur) {
      if (name === 'X-WR-TIMEZONE') calTz = value.trim();
      continue;
    }
    switch (name) {
      case 'SUMMARY': cur.title = unescapeText(value).trim(); break;
      case 'LOCATION': cur.location = unescapeText(value).split('\n').map((s) => s.trim()).filter(Boolean); break;
      case 'URL': cur.url = value.trim(); break;
      case 'UID': cur.uid = value.trim(); break;
      case 'DESCRIPTION': cur.description = unescapeText(value).trim(); break;
      case 'X-ALT-DESC': cur.html = unescapeText(value); break;
      case 'DTSTART': { const r = parseDate(params, value, calTz); if (r) { cur.start = r.date; cur.allDay = r.allDay; } break; }
      case 'DTEND': { const r = parseDate(params, value, calTz); if (r) cur.end = r.date; break; }
      default: break;
    }
  }
  for (const e of events) {
    // CiviCRM event id from the info URL (…&id=39) or the UID (CiviCRM_EventID_39_…).
    const m = /[?&]id=(\d+)/.exec(e.url || '') || /EventID_(\d+)_/.exec(e.uid || '');
    e.id = m ? `civi:${m[1]}` : `ical:${(e.uid || e.title).slice(0, 80)}`;
    const img = /<img[^>]*\bsrc="([^"]+)"/i.exec(e.html || '');
    e.image = img ? img[1].replace(/&amp;/g, '&') : null;
    e.text = htmlToText(e.html) || e.description || '';
  }
  return events.filter((e) => e.title && e.start);
}

// Plain paragraphs from CiviCRM's HTML description.
function htmlToText(html) {
  if (!html) return '';
  return html
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<li[^>]*>/gi, '\n\u2022 ')
    .replace(/<\/(p|h[1-6]|li|div|ul|ol)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;/g, '\u2019')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&[a-z]+;/gi, ' ')
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

export { tzOffsetMinutes, zonedToDate, htmlToText };
