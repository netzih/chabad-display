#!/usr/bin/env node
// Convert hayomyom-raw.json (from tools/hayomyom-download.js) into data/hayomyom.json,
// keyed by Hebrew date ("Kislev 15", "Adar II 3"), English text only.
//   node tools/hayomyom-import.mjs ~/Downloads/hayomyom-raw.json [credit]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { HDate } = await import(path.join(root, 'server', 'node_modules', '@hebcal', 'core', 'dist', 'esm', 'index.js'));

const [src, credit = 'Hayom Yom · Courtesy of Chabad.org'] = process.argv.slice(2);
if (!src) { console.error('usage: hayomyom-import.mjs <hayomyom-raw.json> [credit]'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(src, 'utf8'));

const isHebrew = (t) => (t.match(/[֐-׿]/g) || []).length > (t.match(/[A-Za-z]/g) || []).length;
// Lines that are page furniture, not the day's teaching.
const junk = [/^Torah lessons?:/i, /^Chumash:/i, /^Tehillim:/i, /^Tanya:/i, /^(Share|Print|Email|Subscribe)\b/i,
  /^Hayom Yom\b.*\d{4}$/i, /^(More|Related|Click here)\b/i, /©|copyright/i, /^By the grace of G-d$/i];

// Notes that only concern the Hebrew text (emendations, corrections) — not useful on an English screen.
const hebrewOnly = [/^\(At this point there appears in the Hebrew text/i, /^\(These corrections have since been made/i,
  /should be (amended|corrected) to/i, /meaningful only in Hebrew/i];
// Footnote markers glued to words/punctuation: "Tov)1", "Rebbe9", "peace,\"1".
const cleanFootnotes = (t) => t
  .replace(/([A-Za-z\)\].,;:!?"'\u201d\u2019*])\d{1,2}(?=[\s,.;:)\]"'\u201d\u2019]|$)/g, '$1')
  .replace(/\s+/g, ' ').trim();

const out = {};
let missing = 0;
for (const [tdate, entry] of Object.entries(raw)) {
  const [m, d, y] = tdate.split('/').map(Number);
  const hd = new HDate(new Date(y, m - 1, d));
  const key = `${hd.getMonthName()} ${hd.getDate()}`;
  const paras = (entry.paras || []).map(cleanFootnotes)
    .filter((p) => p && !isHebrew(p) && !junk.some((r) => r.test(p)) && !hebrewOnly.some((r) => r.test(p)));
  if (!paras.length) { missing++; console.warn(`no English text for ${tdate} (${key})`); continue; }
  const text = paras.join('\n\n');
  if (out[key]) {
    // Same Hebrew date from two years (e.g. 29 Cheshvan in a 29- and a 30-day year): keep the first, report differences.
    if (out[key].text !== text) console.warn(`${key}: ${tdate} differs from ${out[key].date}`);
    continue;
  }
  out[key] = { text, source: credit, date: tdate };
}
const dest = path.join(root, 'data', 'hayomyom.json');
fs.writeFileSync(dest, JSON.stringify(out, null, 1));
console.log(`wrote ${Object.keys(out).length} entries to ${dest}${missing ? `, ${missing} days without text` : ''}`);
