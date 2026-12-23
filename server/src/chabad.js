// Chabad-specific calendar data that Hebcal does not ship.
import { HDate, months } from '@hebcal/core';

// Hebrew month numbers follow @hebcal/core: NISAN=1 … ELUL=6, TISHREI=7 … ADAR_II=13.
// `adar: true` means "Adar in a regular year, Adar II in a leap year".
export const CHABAD_DATES = [
  { month: months.TISHREI, day: 6, title: 'Yahrzeit of Rebbetzin Chana', he: 'ו׳ תשרי', note: 'The Rebbe’s mother' },
  { month: months.TISHREI, day: 13, title: 'Yahrzeit of the Rebbe Maharash', he: 'י״ג תשרי', note: 'Fourth Chabad Rebbe' },
  { month: months.CHESHVAN, day: 20, title: 'Birthday of the Rebbe Rashab', he: 'כ׳ מרחשון', note: 'Fifth Chabad Rebbe' },
  { month: months.KISLEV, day: 9, title: 'Birthday & Yahrzeit of the Mitteler Rebbe', he: 'ט׳ כסלו', note: 'Second Chabad Rebbe' },
  { month: months.KISLEV, day: 10, title: 'Liberation of the Mitteler Rebbe', he: 'י׳ כסלו', note: 'Chag HaGeulah' },
  { month: months.KISLEV, day: 19, title: 'Yud-Tes Kislev', he: 'י״ט כסלו', note: 'Rosh Hashanah of Chassidus — liberation of the Alter Rebbe' },
  { month: months.TEVET, day: 5, title: 'Hei Teves — Didan Notzach', he: 'ה׳ טבת', note: 'Victory of the Chabad library' },
  { month: months.TEVET, day: 24, title: 'Yahrzeit of the Alter Rebbe', he: 'כ״ד טבת', note: 'Founder of Chabad, author of the Tanya' },
  { month: months.SHVAT, day: 10, title: 'Yud Shvat', he: 'י׳ שבט', note: 'Yahrzeit of the Frierdiker Rebbe; the Rebbe accepts leadership' },
  { month: months.SHVAT, day: 22, title: 'Yahrzeit of Rebbetzin Chaya Mushka', he: 'כ״ב שבט', note: 'Wife of the Rebbe' },
  { month: 'adar', day: 25, title: 'Birthday of Rebbetzin Chaya Mushka', he: 'כ״ה אדר', note: 'Wife of the Rebbe' },
  { month: months.NISAN, day: 2, title: 'Yahrzeit of the Rebbe Rashab', he: 'ב׳ ניסן', note: 'Fifth Chabad Rebbe' },
  { month: months.NISAN, day: 11, title: 'Yud-Alef Nissan', he: 'י״א ניסן', note: 'Birthday of the Rebbe' },
  { month: months.NISAN, day: 13, title: 'Yahrzeit of the Tzemach Tzedek', he: 'י״ג ניסן', note: 'Third Chabad Rebbe' },
  { month: months.IYYAR, day: 2, title: 'Birthday of the Rebbe Maharash', he: 'ב׳ אייר', note: 'Fourth Chabad Rebbe' },
  { month: months.SIVAN, day: 28, title: 'The Rebbe arrives in America', he: 'כ״ח סיון', note: '1941' },
  { month: months.TAMUZ, day: 3, title: 'Gimmel Tammuz', he: 'ג׳ תמוז', note: 'Yahrzeit (Hilula) of the Rebbe' },
  { month: months.TAMUZ, day: 12, title: 'Yud-Beis Tammuz', he: 'י״ב תמוז', note: 'Liberation of the Frierdiker Rebbe' },
  { month: months.AV, day: 20, title: 'Yahrzeit of Rabbi Levi Yitzchak', he: 'כ׳ מנחם אב', note: 'The Rebbe’s father' },
  { month: months.ELUL, day: 18, title: 'Chai Elul', he: 'ח״י אלול', note: 'Birthday of the Baal Shem Tov and the Alter Rebbe' },
  { month: months.ELUL, day: 29, title: 'Birthday of the Tzemach Tzedek', he: 'כ״ט אלול', note: 'Third Chabad Rebbe' },
];

function occurrence(entry, hyear) {
  let month = entry.month;
  if (month === 'adar') month = HDate.isLeapYear(hyear) ? months.ADAR_II : months.ADAR_I;
  const day = Math.min(entry.day, HDate.daysInMonth(month, hyear));
  return new HDate(day, month, hyear);
}

/** Next `count` Chabad dates on or after `today` (an HDate). */
export function upcomingChabadDates(today, count) {
  const out = [];
  for (const entry of CHABAD_DATES) {
    for (const y of [today.getFullYear(), today.getFullYear() + 1]) {
      const hd = occurrence(entry, y);
      if (hd.abs() >= today.abs()) { out.push({ entry, hd }); break; }
    }
  }
  out.sort((a, b) => a.hd.abs() - b.hd.abs());
  return out.slice(0, count);
}

// The monthly Tehillim cycle by day of the Hebrew month.
const TEHILLIM = [
  null, '1–9', '10–17', '18–22', '23–28', '29–34', '35–38', '39–43',
  '44–48', '49–54', '55–59', '60–65', '66–68', '69–71', '72–76',
  '77–78', '79–82', '83–87', '88–89', '90–96', '97–103', '104–105',
  '106–107', '108–112', '113–118', '119:1–96', '119:97–176', '120–134',
  '135–139', '140–144', '145–150',
];

export function tehillimForDay(hd) {
  const d = hd.getDate();
  const len = HDate.daysInMonth(hd.getMonth(), hd.getFullYear());
  if (d === 29 && len === 29) return '140–150';
  return TEHILLIM[d];
}

export const ALIYOT = ['Rishon', 'Sheini', 'Shlishi', 'Revi’i', 'Chamishi', 'Shishi', 'Shevi’i'];
