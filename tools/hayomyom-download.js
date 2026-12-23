/* Hayom Yom downloader — run in YOUR browser, on chabad.org, with Chabad.org's permission.
 *
 * 1. Open https://www.chabad.org/dailystudy/hayomyom.asp in Chrome (let the page load normally).
 * 2. Open the console: View → Developer → JavaScript Console.
 * 3. Paste this whole file and press Enter. (Chrome may ask you to type "allow pasting" first.)
 *
 * It saves the English text only. It reads one day every 2 seconds for Hebrew year 5787 (a leap year, so Adar I and Adar II are both
 * included): 385 days, about 13 minutes. Progress is saved, so if it stops you can paste it again and
 * it continues. When finished it downloads hayomyom-raw.json — send that file back.
 */
(async function () {
  var START = new Date(2026, 8, 12);   // 1 Tishrei 5787
  var END = new Date(2027, 9, 1);      // 29 Elul 5787
  var DELAY = 2000;
  var KEY = 'hayomyom-download';
  var done = {};
  try { done = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { done = {}; }

  function tdate(d) { return (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear(); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // The day's text: the element whose paragraphs hold the most text.
  function extract(doc) {
    var groups = new Map();
    doc.querySelectorAll('p').forEach(function (p) {
      var t = (p.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t) return;
      // English only: skip paragraphs that are mostly Hebrew/Yiddish letters.
      var heb = (t.match(/[\u0590-\u05FF]/g) || []).length, lat = (t.match(/[A-Za-z]/g) || []).length;
      if (heb > lat) return;
      var g = groups.get(p.parentElement) || { len: 0, paras: [] };
      g.len += t.length; g.paras.push(t);
      groups.set(p.parentElement, g);
    });
    var best = null, bestEl = null;
    groups.forEach(function (g, el) { if (!best || g.len > best.len) { best = g; bestEl = el; } });
    var title = doc.querySelector('h1, .article-header h2, h2');
    return {
      title: title ? title.textContent.replace(/\s+/g, ' ').trim() : '',
      paras: best ? best.paras : [],
      html: bestEl ? bestEl.innerHTML.slice(0, 20000) : '',
    };
  }

  function save() {
    var blob = new Blob([JSON.stringify(done, null, 1)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'hayomyom-raw.json';
    document.body.appendChild(a); a.click(); a.remove();
  }

  var days = [];
  for (var d = new Date(START); d <= END; d.setDate(d.getDate() + 1)) days.push(new Date(d));
  console.log('%cHayom Yom: ' + Object.keys(done).length + ' already saved, ' + days.length + ' total', 'font-weight:bold');

  for (var i = 0; i < days.length; i++) {
    var key = tdate(days[i]);
    if (done[key]) continue;
    var url = '/dailystudy/hayomyom.asp?tdate=' + key;
    try {
      var res = await fetch(url, { credentials: 'include' });
      var html = await res.text();
      if (!res.ok || /<title>\s*Just a moment/i.test(html)) {
        console.warn('Stopped at ' + key + ' (HTTP ' + res.status + '). Reload the page, then paste the script again to continue.');
        localStorage.setItem(KEY, JSON.stringify(done));
        return;
      }
      var r = extract(new DOMParser().parseFromString(html, 'text/html'));
      if (r.paras.join('').length < 40) {
        console.warn('No text found for ' + key + '; saving what we have so the page layout can be checked.');
        done[key] = r;
        localStorage.setItem(KEY, JSON.stringify(done));
        save();
        return;
      }
      done[key] = r;
      localStorage.setItem(KEY, JSON.stringify(done));
      console.log((i + 1) + '/' + days.length + ' ' + key + ': ' + r.paras[0].slice(0, 70) + '…');
    } catch (e) {
      console.warn('Error at ' + key + ': ' + e.message + ' — paste the script again to continue.');
      return;
    }
    await sleep(DELAY);
  }
  console.log('%cDone — downloading hayomyom-raw.json', 'font-weight:bold;color:green');
  save();
})();
