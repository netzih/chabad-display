/* Chabad Display client.
 * Plain ES5 on purpose: older LG webOS / Samsung Tizen browsers must run it.
 * Everything comes from one JSON feed (see server/src/feed.js). */
(function () {
  'use strict';

  var params = parseQuery(location.search);
  // ?server=https://tv.example.org/ when this page is the copy built into a TV app (used while the server is down).
  var SERVER = params.server ? params.server.replace(/\/?$/, '/') : '';
  var FEED_URL = params.feed || window.DISPLAY_FEED_URL || SERVER + 'api/feed.json';
  var AHEAD_URL = SERVER + 'api/ahead.json';
  var REFRESH_MS = 2 * 60 * 1000;
  var AHEAD_MS = 30 * 60 * 1000;
  var STALE_MS = 15 * 60 * 1000;
  var K_FEED = 'chabad-display-feed', K_AHEAD = 'chabad-display-ahead', K_PORTRAIT = 'chabad-display-portrait';

  var feed = null;         // what is on screen: the live feed, or a step from the look-ahead
  var live = null;         // last feed from the server
  var ahead = null;        // the next two weeks, for when the server can't be reached
  var shownKey = '';
  var skew = 0;            // server clock − device clock
  var lastOk = 0;
  var loadedAt = Date.now();
  var shift = { x: 0, y: 0 };
  var scale = 1;

  var stage = byId('stage');

  // ---------- helpers ----------
  function byId(id) { return document.getElementById(id); }
  function parseQuery(q) {
    var out = {};
    q.replace(/^\?/, '').split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('=');
      var k = decodeURIComponent(i < 0 ? kv : kv.slice(0, i));
      out[k] = i < 0 ? '1' : decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' '));
    });
    return out;
  }
  function h(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function setText(id, t) { var el = byId(id); if (el) el.textContent = t || ''; }
  function now() { return Date.now() + skew; }
  // A Date whose UTC fields are the display location's wall-clock time.
  function wall(ms) { return new Date((ms == null ? now() : ms) + (feed ? feed.utcOffsetMinutes : 0) * 60000); }
  // Saved copies also go to the TV app around this page (if any), so its built-in copy of the display
  // can show them when the server is down: Android through window.CDHost, LG/Samsung through postMessage.
  function storageGet(k) {
    var v = null;
    try { if (window.CDHost) v = window.CDHost.load(k); } catch (e) { /* no host */ }
    if (!v) { try { v = window.localStorage.getItem(k); } catch (e2) { /* private mode */ } }
    return v || null;
  }
  function storageSet(k, v) {
    try { window.localStorage.setItem(k, v); } catch (e) { /* private mode or full */ }
    try { if (window.CDHost) window.CDHost.save(k, v); } catch (e2) { /* no host */ }
    try { if (window.parent && window.parent !== window) window.parent.postMessage(JSON.stringify({ cdCache: k, v: v }), '*'); } catch (e3) { /* no parent */ }
  }
  function parseJson(s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  // Relative URLs from the feed point at the server, not at the built-in copy.
  function resolve(u) {
    if (!u || !SERVER || /^[a-z][a-z0-9+.-]*:/i.test(u)) return u;
    if (u.charAt(0) === '/') return SERVER.replace(/^(https?:\/\/[^\/]+).*$/, '$1') + u;
    return SERVER + u;
  }

  function splitTime(t) { // "4:33 PM" → ["4:33", "PM"]
    var m = /^(.*?)\s*([AP]M)$/i.exec(t || '');
    return m ? [m[1], m[2]] : [t || '', ''];
  }
  function countdown(iso) {
    var target = Date.parse(iso), t = now();
    if (isNaN(target) || target <= t) return '';
    var dayDiff = Math.floor(wall(target).getTime() / 86400000) - Math.floor(wall(t).getTime() / 86400000);
    if (dayDiff === 1) return 'tomorrow';
    if (dayDiff > 1) return 'in ' + dayDiff + ' days';
    var min = Math.round((target - t) / 60000);
    if (min < 60) return 'in ' + min + ' min';
    var hr = Math.floor(min / 60), rem = min % 60;
    return 'in ' + hr + ' hr' + (rem ? ' ' + rem + ' min' : '');
  }

  // ---------- layout ----------
  function layout() {
    var W = window.innerWidth, H = window.innerHeight;
    scale = Math.min(W / 1920, H / 1080);
    var x = (W - 1920 * scale) / 2 + shift.x, y = (H - 1080 * scale) / 2 + shift.y;
    var t = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
    stage.style.webkitTransform = t;
    stage.style.transform = t;
  }
  // Nudge the whole picture a few pixels now and then to avoid burn-in.
  function nudge() {
    shift.x = Math.round(Math.random() * 8 - 4);
    shift.y = Math.round(Math.random() * 8 - 4);
    layout();
  }

  // ---------- clock ----------
  var lastMinute = -1;
  function tick() {
    var d = wall();
    var m = d.getUTCMinutes();
    if (m !== lastMinute) {
      lastMinute = m;
      var hr = d.getUTCHours();
      var h12 = hr % 12 || 12;
      setText('hm', h12 + ':' + (m < 10 ? '0' : '') + m);
      setText('ampm', hr < 12 ? 'AM' : 'PM');
      if (choose()) { /* moved to the next look-ahead step; already redrawn */ } else if (feed) { renderZmanim(); renderShabbat(); }
      // Daily reload in the small hours picks up new code, but only if the server is there to reload from.
      if (hr === 3 && m === 30 && Date.now() - loadedAt > 3600000) reloadIfReachable();
    }
    var st = byId('status');
    var stale = !lastOk || Date.now() - lastOk > STALE_MS;
    st.className = 'status' + (stale && feed ? ' stale' : '');
  }

  // ---------- feed ----------
  function feedUrl() {
    var u = FEED_URL;
    if (params.at) u += (u.indexOf('?') < 0 ? '?' : '&') + 'at=' + encodeURIComponent(params.at);
    return u;
  }
  function get(url, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.timeout = 20000;
    xhr.onload = function () { if (xhr.status === 200) cb(xhr.responseText); };
    xhr.send();
  }
  function load() {
    var sent = Date.now();
    get(feedUrl(), function (text) {
      var f = parseJson(text);
      if (!f || !f.zmanim) return;               // keep the last good feed
      skew = f.serverTime + (Date.now() - sent) / 2 - Date.now();
      lastOk = Date.now();
      if (!params.at) storageSet(K_FEED, text);
      live = f;
      choose(true);
    });
  }
  function loadAhead() {
    if (params.at || params.feed) return;
    get(AHEAD_URL + '?t=' + Date.now(), function (text) {
      var a = parseJson(text);
      if (!a || !a.steps || !a.steps.length) return;
      storageSet(K_AHEAD, text);
      ahead = a;
      choose();
    });
  }
  function reloadIfReachable() {
    get(SERVER + 'healthz?t=' + Date.now(), function () { location.reload(); });
  }

  // The look-ahead step in effect now, as a complete feed.
  function stepFeed(i) {
    var s = ahead.steps[i], f = {}, k;
    for (k in ahead.base) if (ahead.base.hasOwnProperty(k)) f[k] = ahead.base[k];
    for (k in s) if (s.hasOwnProperty(k) && k !== 'events' && k !== 'from') f[k] = ahead.parts[s[k]];
    f.events = [];
    for (var j = 0; j < s.events.length; j++) {
      var src = ahead.events[s.events[j][0]], e = {};
      if (!src) continue;
      for (k in src) if (src.hasOwnProperty(k)) e[k] = src[k];
      e.when = s.events[j][1];
      e.days = s.events[j][2];
      f.events.push(e);
    }
    f.generatedAt = s.from;
    return f;
  }
  // Show the live feed while it is current; once the clock passes a change (midnight, sunset,
  // Havdalah…) that the server hasn't sent yet, show the matching look-ahead step instead.
  // Returns true if the screen was redrawn.
  function choose(force) {
    var t = now(), pick = live, key = live ? 'live:' + live.generatedAt : '';
    if (ahead && ahead.steps && !params.at) {
      var i = -1;
      for (var j = 0; j < ahead.steps.length; j++) { if (Date.parse(ahead.steps[j].from) <= t) i = j; else break; }
      if (i >= 0 && (!live || Date.parse(ahead.steps[i].from) > Date.parse(live.generatedAt))) {
        pick = stepFeed(i);
        key = 'ahead:' + ahead.generatedAt + ':' + i;
      }
    }
    if (!pick || (key === shownKey && !force)) return false;
    shownKey = key;
    apply(pick);
    return true;
  }
  function apply(f) {
    var first = !feed;
    feed = f;
    lastMinute = -1;
    renderStatic();
    renderShabbat();
    renderNotices();
    renderZmanim();
    renderStudy();
    if (first) startRotator(); else rebuildPanels();
    tick();
    stage.className = '';
  }

  // ---------- renderers ----------
  function renderStatic() {
    var p = feed.portrait || {};
    setText('cap1', p.caption);
    setText('cap2', p.subcaption);
    var img = byId('portrait-img'), src = resolve(p.image);
    if (src && img.getAttribute('data-src') !== src) {
      img.setAttribute('data-src', src);
      // The photo is kept on the TV too, so it still shows when the server can't be reached.
      var saved = parseJson(storageGet(K_PORTRAIT));
      var have = saved && saved.src === p.image && saved.data;
      img.onload = function () {
        img.parentNode.className = 'portrait-frame has-img';
        if (!have) savePortrait(src, p.image);
      };
      img.onerror = function () { img.parentNode.className = 'portrait-frame'; };
      img.src = have ? saved.data : src;
    }
    setText('org-name', feed.org && feed.org.name);
    setText('org-web', feed.org && feed.org.website);
    setText('greg', feed.today.gregorian);
    setText('heb-en', feed.today.hebrew + (feed.today.afterSunset ? '  ·  from sunset' : ''));
    setText('heb-he', feed.today.hebrewHe);
    setText('foot-left', 'Zmanim for ' + feed.location.name);
    setText('foot-right', (feed.org && feed.org.tagline) || '');
  }

  function savePortrait(src, key) {
    if (params.at || typeof FileReader === 'undefined') return;
    var xhr = new XMLHttpRequest();
    try { xhr.open('GET', src, true); xhr.responseType = 'blob'; } catch (e) { return; }
    xhr.onload = function () {
      if (xhr.status !== 200 || !xhr.response || xhr.response.size > 1500000) return;
      var r = new FileReader();
      r.onload = function () { storageSet(K_PORTRAIT, JSON.stringify({ src: key, data: r.result })); };
      r.readAsDataURL(xhr.response);
    };
    xhr.send();
  }

  function timeCell(label, t, sub, iso) {
    var cell = h('div', 't');
    cell.appendChild(h('div', 't-label', label));
    var parts = splitTime(t);
    var tm = h('div', 't-time', parts[0]);
    if (parts[1]) tm.appendChild(h('small', null, parts[1]));
    cell.appendChild(tm);
    cell.appendChild(h('div', 't-day', sub));
    var cd = iso ? countdown(iso) : '';
    if (cd) cell.appendChild(h('div', 't-count', cd));
    return cell;
  }

  function renderShabbat() {
    var s = feed.shabbat, card = byId('shabbat'), times = byId('sh-times');
    if (!s) { card.style.display = 'none'; return; }
    card.style.display = '';
    var t = now();
    var inProgress = s.candles.length && Date.parse(s.candles[0].iso) <= t;
    var greeting = s.isYomTov ? 'Chag Sameach' : (/shabbos/i.test(s.endLabel) ? 'Good Shabbos' : 'Shabbat Shalom');
    setText('sh-kicker', inProgress ? greeting : (s.candles.length ? 'Coming up · ' + s.candles[0].longDay : 'Coming up'));
    setText('sh-title', s.title);
    setText('sh-he', s.titleHe);
    setText('sh-subtitle', s.subtitle);
    card.className = 'card shabbat' + (inProgress ? ' now' : '');

    var sv = byId('sh-services');
    clear(sv);
    var list = s.services || [];
    for (var j = 0; j < list.length; j++) {
      if (Date.parse(list[j].iso) + 3 * 3600000 < t) continue;
      if (sv.firstChild || s.titleHe || s.subtitle) sv.appendChild(h('i'));
      sv.appendChild(h('b', null, list[j].title));
      sv.appendChild(document.createTextNode(list[j].time));
    }

    clear(times);
    var nextCandle = null;
    for (var i = 0; i < s.candles.length; i++) {
      if (Date.parse(s.candles[i].iso) > t) { nextCandle = s.candles[i]; break; }
    }
    if (nextCandle) times.appendChild(timeCell('Candle lighting', nextCandle.time, nextCandle.day, nextCandle.iso));
    times.appendChild(timeCell(s.endLabel, s.havdalah.time, s.havdalah.day, inProgress ? s.havdalah.iso : null));
  }

  function renderNotices() {
    var box = byId('notices');
    clear(box);
    var list = feed.notices || [];
    for (var i = 0; i < list.length && i < 3; i++) {
      var n = h('span', 'notice', list[i].text);
      if (list[i].time) n.appendChild(h('b', null, list[i].day + ' · ' + list[i].time));
      box.appendChild(n);
    }
    box.className = 'notices' + (list.length ? ' on' : '');
  }

  function renderStudy() {
    var box = byId('study-list');
    clear(box);
    var list = feed.learning || [];
    for (var i = 0; i < list.length; i++) {
      var r = h('div', 'srow');
      r.appendChild(h('div', 'srow-label', list[i].short || list[i].label));
      r.appendChild(h('div', 'srow-value', list[i].value));
      box.appendChild(r);
    }
    byId('study').style.display = list.length && feed.studyCard !== false ? '' : 'none';
  }

  function renderZmanim() {
    var box = byId('zmanim');
    clear(box);
    var t = now(), nextFound = false;
    for (var i = 0; i < feed.zmanim.length; i++) {
      var z = feed.zmanim[i];
      var ms = z.iso ? Date.parse(z.iso) : NaN;
      var cls = 'z';
      if (!isNaN(ms) && ms < t) cls += ' past';
      else if (!nextFound && !isNaN(ms)) { cls += ' next'; nextFound = true; }
      var el = h('div', cls);
      el.appendChild(h('div', 'z-he', z.he));
      el.appendChild(h('div', 'z-label', z.label));
      el.appendChild(h('div', 'z-time', z.time));
      box.appendChild(el);
    }
  }

  // ---------- rotating panel ----------
  var panels = [];
  var pIndex = 0, pOffset = 0, rotTimer = null;

  function dateBox(dayStr) { // "Thu, Nov 26"
    var m = /^(\w+),\s*(\w+)\s+(\d+)/.exec(dayStr || '');
    var box = h('div', 'datebox');
    box.appendChild(h('div', 'dow', m ? m[1] + ' · ' + m[2] : ''));
    box.appendChild(h('div', 'dnum', m ? m[3] : ''));
    return box;
  }
  function row(day, title, sub, he, when, hot) {
    var r = h('div', 'row');
    r.appendChild(dateBox(day));
    var main = h('div', 'row-main');
    main.appendChild(h('div', 'row-title', title));
    if (sub) main.appendChild(h('div', 'row-sub', sub));
    r.appendChild(main);
    if (he) { var hb = h('div', 'row-he', he); hb.setAttribute('dir', 'rtl'); r.appendChild(hb); }
    if (when) r.appendChild(h('div', 'chip' + (hot ? ' hot' : ''), when));
    return r;
  }

  function buildPanels() {
    var out = [], f = feed;
    var order = (f.slides && f.slides.order) || ['events', 'spotlight', 'hayomyom', 'chabad', 'holidays', 'announcements'];
    for (var i = 0; i < order.length; i++) {
      var k = order[i], items = [], j;
      if (k === 'events' && f.events && f.events.length) {
        for (j = 0; j < f.events.length; j++) {
          var e = f.events[j];
          items.push(row(e.day, e.title, [e.time, e.location].filter(Boolean).join('  ·  '), null, e.when, e.days <= 1));
        }
        out.push({ title: 'Upcoming Events', items: items, scroll: true });
      } else if (k === 'spotlight' && f.events) {
        for (j = 0; j < f.events.length; j++) {
          var ev = f.events[j];
          if (!ev.flyer) continue;
          out.push({ spot: {
            kicker: (ev.recurring ? 'Every week' : 'Upcoming event') + '  ·  ' + ev.when,
            title: ev.title, when: ev.longDay + '  ·  ' + ev.time, where: ev.location,
            blurb: ev.blurb, image: resolve(ev.flyer), qr: ev.qr } });
        }
      } else if (k === 'hayomyom' && f.hayomYom && f.hayomYom.text) {
        out.push({ title: f.hayomYom.title, text: f.hayomYom.text, source: f.hayomYom.source, wide: true });
      } else if (k === 'learning' && f.learning && f.learning.length) {
        var grid = h('div', 'grid');
        for (j = 0; j < f.learning.length; j++) {
          var l = f.learning[j], cell = h('div', 'cell');
          var lab = h('div', 'cell-label', l.label);
          var he = h('span', 'he', l.he); he.setAttribute('dir', 'rtl');
          lab.appendChild(he);
          cell.appendChild(lab);
          cell.appendChild(h('div', 'cell-value', l.value));
          grid.appendChild(cell);
        }
        out.push({ title: 'Today’s Study · Chitas & Rambam', items: [grid] });
      } else if (k === 'chabad' && f.chabad && f.chabad.length) {
        for (j = 0; j < f.chabad.length; j++) {
          var c = f.chabad[j];
          items.push(row(c.date, c.title, c.hebrewDate + '  ·  ' + c.note, c.he, c.when, c.days <= 1));
        }
        out.push({ title: 'Chassidic Calendar', items: items });
      } else if (k === 'holidays' && f.holidays && f.holidays.length) {
        for (j = 0; j < f.holidays.length; j++) {
          var hd = f.holidays[j];
          items.push(row(hd.date, hd.title, hd.hebrewDate, hd.he, hd.when, hd.days <= 1));
        }
        out.push({ title: 'Holidays Ahead', items: items });
      } else if (k === 'announcements' && f.announcements && f.announcements.length) {
        for (j = 0; j < f.announcements.length; j++) {
          var a = f.announcements[j], box = h('div', 'announce');
          if (a.image) {
            out.push({ spot: { kicker: 'Announcement', title: a.title, when: '', where: '', blurb: a.body, image: resolve(a.image), qr: '' } });
            continue;
          }
          if (a.title) box.appendChild(h('div', 'announce-title', a.title));
          if (a.body) box.appendChild(h('div', null, a.body));
          out.push({ title: a.heading || 'Announcements', items: [box], single: true, wide: true });
        }
      } else if (k === 'quotes' && f.quotes && f.quotes.length) {
        var q = f.quotes[Math.floor(wall().getTime() / 86400000) % f.quotes.length];
        var qb = h('div');
        qb.appendChild(h('div', 'quote', '“' + q.text + '”'));
        if (q.source) qb.appendChild(h('div', 'quote-src', '— ' + q.source));
        out.push({ title: q.heading || 'A Thought for Today', items: [qb], single: true, wide: true });
      }
    }
    if (!out.length) out.push({ title: feed.org ? feed.org.name : '', items: [h('div', 'empty', 'Nothing scheduled.')] });
    return out;
  }

  function rebuildPanels() {
    panels = buildPanels();
    if (pIndex >= panels.length) { pIndex = 0; pOffset = 0; }
  }

  // Long text (Hayom Yom): largest font that fits; if even the smallest overflows, page by sentences.
  function fillText(p, body, avail) {
    var sentences = p.sentences || (p.sentences = p.text.match(/[^.!?;]+[.!?;]+[\u201d\u2019"')]*\s*|[^.!?;]+$/g) || [p.text]);
    var start = pOffset, el = h('div', 'longtext');
    body.appendChild(el);
    var src = p.source ? h('div', 'longtext-src', p.source) : null;
    function fits(size, from, to) {
      el.style.fontSize = size + 'px';
      el.textContent = (from > 0 ? '\u2026 ' : '') + sentences.slice(from, to).join('').replace(/\s+$/, '') + (to < sentences.length ? ' \u2026' : '');
      return body.offsetHeight <= avail;
    }
    if (src) body.appendChild(src);
    var sizes = [40, 37, 34, 31, 29, 27, 25];
    for (var i = 0; i < sizes.length; i++) {
      if (fits(sizes[i], start, sentences.length)) { p.nextOffset = 0; return; }
    }
    if (src) body.removeChild(src);
    var end = start + 1;
    while (end < sentences.length && fits(27, start, end + 1)) end++;
    fits(27, start, end);
    p.nextOffset = end < sentences.length ? end : 0;
  }

  function showSpot(p) {
    var sp = p.spot;
    setText('spot-kicker', sp.kicker);
    setText('spot-title', sp.title);
    setText('spot-when', sp.when);
    setText('spot-where', sp.where);
    setText('spot-blurb', sp.blurb);
    var wrap = byId('spot-flyer'), img = byId('spot-img');
    img.onload = function () {
      wrap.className = 'spot-flyer' + (img.naturalWidth / img.naturalHeight > 1.15 ? ' wide' : '');
      img.style.visibility = '';
    };
    // Offline and the flyer isn't in the TV's cache: show the event without it.
    img.onerror = function () { wrap.className = 'spot-flyer none'; };
    wrap.className = 'spot-flyer' + (wrap.className.indexOf('wide') >= 0 ? ' wide' : '');
    if (img.getAttribute('src') !== sp.image) { img.style.visibility = 'hidden'; img.src = sp.image; }
    else if (img.complete && img.naturalWidth) img.onload();
    byId('spot-qr').innerHTML = sp.qr || '';
    byId('spot-qr-wrap').style.display = sp.qr ? '' : 'none';
    // Drop whole lines from the end until the description fits (never cut mid-line).
    var bl = byId('spot-blurb'), lines = String(sp.blurb || '').split('\n');
    while (lines.length > 1 && bl.scrollHeight > bl.clientHeight + 2) {
      lines.pop();
      bl.textContent = lines.join('\n');
    }
    // progress bar across the bottom of the card
    var bar = byId('spot-bar');
    bar.style.webkitTransition = bar.style.transition = 'none';
    bar.style.width = '0';
    p.dwell = (feed.slides && feed.slides.spotlightSeconds) || 20;
    setTimeout(function () {
      bar.style.webkitTransition = bar.style.transition = 'width ' + p.dwell + 's linear';
      bar.style.width = '100%';
    }, 50);
  }

  function showPanel() {
    var p = panels[pIndex];
    var body = byId('rot-body');
    var rot = body.parentNode;
    var right = byId('stage').querySelector('.right');
    right.className = 'right' + (p.spot ? ' spotlight' : '');
    p.dwell = 0;
    if (p.spot) { showSpot(p); drawDots(); return; }
    setText('rot-title', p.title);
    byId('bottom').className = 'bottom' + (p.wide ? ' wide' : '');
    body.className = 'rot-body';
    body.style.height = '';
    clear(body);
    if (p.scroll) {
      // Everything in one list; if it is taller than the box, glide down slowly, pause, and come back next time.
      var avail0 = rot.clientHeight - byId('rot-title').parentNode.offsetHeight - 14 - 44;
      var inner = h('div', 'scroller');
      for (var k = 0; k < p.items.length; k++) inner.appendChild(p.items[k]);
      body.appendChild(inner);
      body.style.height = avail0 + 'px';
      body.className = 'rot-body scrolling';
      var over = inner.offsetHeight - avail0;
      inner.style.webkitTransition = inner.style.transition = 'none';
      inner.style.webkitTransform = inner.style.transform = 'translateY(0)';
      p.nextOffset = 0;
      if (over > 4) {
        var travel = Math.max(4, over / 28);
        p.dwell = 4 + travel + 4;
        setTimeout(function () {
          inner.style.webkitTransition = '-webkit-transform ' + travel + 's linear';
          inner.style.transition = 'transform ' + travel + 's linear';
          inner.style.webkitTransform = inner.style.transform = 'translateY(' + (-over) + 'px)';
        }, 4000);
      }
      drawDots();
      return;
    }
    p.shownChars = 0;
    if (p.text) {
      fillText(p, body, rot.clientHeight - byId('rot-title').parentNode.offsetHeight - 14 - 44);
      p.shownChars = (body.textContent || '').length;
      drawDots();
      return;
    }
    // Fill until the box overflows; the rest becomes the next page of this panel.
    var avail = rot.clientHeight - byId('rot-title').parentNode.offsetHeight - 14 - 44;
    var i = pOffset;
    for (; i < p.items.length; i++) {
      body.appendChild(p.items[i]);
      if (body.offsetHeight > avail && i > pOffset) { body.removeChild(p.items[i]); break; }
    }
    p.nextOffset = i < p.items.length ? i : 0;
    drawDots();
  }

  function drawDots() {
    var dots = byId('rot-dots');
    clear(dots);
    for (var d = 0; d < panels.length; d++) dots.appendChild(h('i', d === pIndex ? 'on' : null));
  }

  function advance() {
    var p = panels[pIndex];
    if (p && p.nextOffset) pOffset = p.nextOffset;
    else { pIndex = (pIndex + 1) % panels.length; pOffset = 0; }
  }

  function startRotator() {
    rebuildPanels();
    if (params.slide) pIndex = Math.min(+params.slide || 0, panels.length - 1);
    showPanel();
    var secs = (feed.slides && feed.slides.seconds) || 15;
    function next() {
      // Text slides stay up long enough to read: about 12 characters per second, never less than the default.
      var p = panels[pIndex], shown = p && p.shownChars ? Math.round(p.shownChars / 12) : 0;
      if (p && p.dwell) shown = p.dwell;
      rotTimer = setTimeout(function () {
        var body = byId('rot-body');
        body.className = 'rot-body fade';
        setTimeout(function () {
          advance();
          if (pIndex === 0 && !pOffset) rebuildPanels();
          showPanel();
          body.className = 'rot-body';
          next();
        }, 600);
      }, (p && p.dwell ? p.dwell : Math.max(secs, Math.min(shown, 75))) * 1000);
    }
    next();
  }

  // ---------- Google Cast receiver mode (Vizio & any Chromecast built-in TV) ----------
  function startCastReceiver() {
    var s = document.createElement('script');
    s.src = 'https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js';
    s.onload = function () {
      try {
        var ctx = window.cast.framework.CastReceiverContext.getInstance();
        ctx.start({ disableIdleTimeout: true, skipPlayersLoad: true, maxInactivity: 3600, statusText: 'Chabad Display' });
      } catch (e) { /* still show the page */ }
    };
    document.head.appendChild(s);
  }

  // ---------- boot ----------
  window.addEventListener('resize', layout);
  layout();
  if (!params.at) {
    live = parseJson(storageGet(K_FEED));
    if (!params.feed) ahead = parseJson(storageGet(K_AHEAD));
    choose(true);
  }
  load();
  loadAhead();
  setInterval(load, REFRESH_MS);
  setInterval(loadAhead, AHEAD_MS);
  setInterval(tick, 1000);
  setInterval(nudge, 10 * 60 * 1000);
  if (params.cast) startCastReceiver();
})();
