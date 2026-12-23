/* TV app shell for LG webOS and Samsung Tizen.
 * Loads the hosted display page full-screen, keeps the TV's screensaver off while open,
 * and exits on Back so the TV is a normal TV again. ES5 only. */
(function () {
  'use strict';
  var STORE = 'displayUrl';
  var frame = document.getElementById('frame');
  var msg = document.getElementById('msg');
  var setup = document.getElementById('setup');
  var addr = document.getElementById('addr');
  var connectBtn = document.getElementById('connect');
  var statusEl = document.getElementById('status');
  var keep = []; // hold references so service bridges are not garbage-collected
  var base = saved() || normalize(window.DISPLAY_URL || '').url;
  var setupOpen = false;
  var checking = false;
  var retryTimer = null;
  var offline = false;     // showing the built-in copy because the server can't be reached
  var CACHE_KEYS = ['chabad-display-feed', 'chabad-display-ahead', 'chabad-display-portrait'];

  function show(text) { msg.style.display = text ? 'block' : 'none'; msg.textContent = text || ''; }
  function saved() { try { return window.localStorage.getItem(STORE) || ''; } catch (e) { return ''; } }
  function store(u) { try { window.localStorage.setItem(STORE, u); } catch (e) { /* private storage off */ } }
  function hostOf(u) { return u.replace(/^https?:\/\//, '').replace(/\/$/, ''); }

  /** "TV.MyShul.org/api/feed.json" → { url: "https://tv.myshul.org/", typedScheme: false } */
  function normalize(text) {
    var s = String(text || '').replace(/\s+/g, '');
    if (!s) return { url: '', typedScheme: false };
    var typedScheme = /^https?:\/\//i.test(s);
    if (!typedScheme) s = 'https://' + s;
    s = s.replace(/[?#].*$/, '')
      .replace(/\/(api\/[^\/]*|index\.html|admin\/?)$/i, '')
      .replace(/^(https?:\/\/[^\/]+)/i, function (m) { return m.toLowerCase(); })
      .replace(/\/?$/, '/');
    return { url: s, typedScheme: typedScheme };
  }

  /** Asks the server who it is, so a typo or a random website is caught before saving. */
  function check(u, cb) {
    var xhr = new XMLHttpRequest();
    var done = false;
    function finish(err, info) { if (!done) { done = true; cb(err, info); } }
    try { xhr.open('GET', u + 'api/info?t=' + Date.now(), true); } catch (e) { finish('bad'); return; }
    xhr.timeout = 12000;
    xhr.onload = function () {
      var info = null;
      try { info = JSON.parse(xhr.responseText); } catch (e) { /* not JSON */ }
      if (xhr.status === 200 && info && info.app === 'chabad-display') finish(null, info);
      else finish(xhr.status ? 'notdisplay' : 'unreachable');
    };
    xhr.onerror = xhr.ontimeout = function () { finish('unreachable'); };
    xhr.send();
  }

  // ---- first-run setup: which display server this TV shows ----
  function setStatus(text, isErr) { statusEl.textContent = text || ''; statusEl.className = isErr ? 'err' : ''; }
  function openSetup() {
    if (setupOpen) return;
    setupOpen = true;
    clearTimeout(retryTimer);
    offline = false;
    frame.src = 'about:blank';
    frame.style.visibility = 'hidden';
    show('');
    addr.value = base ? hostOf(base) : '';
    setStatus('');
    setup.style.display = 'block';
    document.body.style.cursor = '';
    setTimeout(function () { addr.focus(); }, 50);
  }
  function closeSetup() {
    setupOpen = false;
    setup.style.display = 'none';
    try { addr.blur(); } catch (e) { /* ignore */ }
    start();
  }
  function connect() {
    if (checking) return;
    var n = normalize(addr.value);
    if (!n.url) { setStatus('Please type the address first.', true); return; }
    checking = true;
    setStatus('Checking ' + hostOf(n.url) + '…');
    check(n.url, function (err, info) {
      // A server on the local network may not have HTTPS; try plain HTTP if the person didn't type a scheme.
      if (err === 'unreachable' && !n.typedScheme) {
        var plain = n.url.replace(/^https:/, 'http:');
        check(plain, function (err2, info2) { finished(err2, info2, plain); });
      } else finished(err, info, n.url);
    });
    function finished(err, info, u) {
      checking = false;
      if (err) {
        setStatus(err === 'notdisplay'
          ? hostOf(u) + ' is a website, but not a display. Check the address with your administrator.'
          : 'Could not reach ' + hostOf(u) + '. Check the spelling and the TV’s internet connection.', true);
        return;
      }
      if (u !== base) { for (var i = 0; i < CACHE_KEYS.length; i++) { try { window.localStorage.removeItem(CACHE_KEYS[i]); } catch (e) { /* ignore */ } } }
      base = u;
      store(u);
      setStatus('Connected to ' + (info.org || hostOf(u)) + ' ✓');
      setTimeout(closeSetup, 1200);
    }
  }
  connectBtn.addEventListener('click', connect);

  // ---- reach the server first, so an offline TV shows a friendly message instead of an error page ----
  function start() {
    clearTimeout(retryTimer);
    if (!base) { openSetup(); return; }
    var xhr = new XMLHttpRequest();
    xhr.open('GET', base + 'healthz?t=' + Date.now(), true);
    xhr.timeout = 15000;
    xhr.onload = function () {
      if (setupOpen) return;
      if (xhr.status === 200) {
        offline = false;
        frame.src = base;
        reveal();
      } else retry();
    };
    xhr.onerror = xhr.ontimeout = retry;
    xhr.send();
  }
  function reveal() {
    document.body.style.cursor = 'none';
    // Reveal right away; the display page has the same navy background while it loads.
    setTimeout(function () { if (!setupOpen) { frame.style.visibility = 'visible'; show(''); } }, 300);
  }
  function hasCopy() { try { return !!window.localStorage.getItem('chabad-display-feed'); } catch (e) { return false; } }
  function retry() {
    if (setupOpen) return;
    if (hasCopy()) {
      // Server or internet is down: show the copy of the display built into this app, which runs on
      // the saved data and its two-week look-ahead. Check for the server every minute and switch back.
      if (!offline) {
        offline = true;
        frame.src = 'display/index.html?server=' + encodeURIComponent(base);
        reveal();
      }
      retryTimer = setTimeout(start, 60000);
      return;
    }
    show('Can’t reach ' + hostOf(base) + '. Trying again in 30 seconds…\nHold OK to change the address.');
    retryTimer = setTimeout(start, 30000);
  }

  // The display page sends its saved data here, so the built-in copy has it when the server is down.
  window.addEventListener('message', function (e) {
    if (e.source !== frame.contentWindow) return;
    var m = null;
    try { m = JSON.parse(e.data); } catch (err) { return; }
    if (!m || typeof m.cdCache !== 'string' || typeof m.v !== 'string') return;
    for (var i = 0; i < CACHE_KEYS.length; i++) {
      if (CACHE_KEYS[i] === m.cdCache) { try { window.localStorage.setItem(m.cdCache, m.v); } catch (err2) { /* full */ } return; }
    }
  });

  // ---- platform: LG webOS ----
  function luna(uri, params, cb) {
    var b = new window.PalmServiceBridge();
    b.onservicecallback = function (m) { try { if (cb) cb(JSON.parse(m)); } catch (e) { /* ignore */ } };
    b.call(uri, JSON.stringify(params || {}));
    keep.push(b);
    return b;
  }
  function webosKeepAwake() {
    var name = 'chabad-display';
    // The TV asks registered apps before starting its screensaver; answering ack:false declines it.
    luna('luna://com.webos.service.tvpower/power/registerScreenSaverRequest',
      { subscribe: true, clientName: name },
      function (r) {
        if (r && r.timestamp) {
          luna('luna://com.webos.service.tvpower/power/responseScreenSaverRequest',
            { clientName: name, ack: false, timestamp: r.timestamp });
        }
      });
  }

  // ---- platform: Samsung Tizen ----
  function tizenKeepAwake() {
    try {
      window.webapis.appcommon.setScreenSaver(window.webapis.appcommon.AppCommonScreenSaverState.SCREEN_SAVER_OFF);
    } catch (e) { /* older firmware */ }
    try { window.tizen.power.request('SCREEN', 'SCREEN_NORMAL'); } catch (e2) { /* no power privilege */ }
  }

  function exitApp() {
    try { if (window.tizen) { window.tizen.application.getCurrentApplication().exit(); return; } } catch (e) { /* fall through */ }
    try { if (window.PalmSystem) { window.PalmSystem.platformBack(); return; } } catch (e2) { /* fall through */ }
    window.close();
  }

  var BACK = { 461: 1, 10009: 1, 8: 1, 27: 1 };   // webOS Back, Tizen Return, Backspace, Esc
  var OK = { 13: 1 };
  var RED = { 403: 1 };                            // red color key on LG and Samsung remotes
  var holdTimer = null;
  var held = false;

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    if (setupOpen) {
      if (held && OK[k]) { e.preventDefault(); return; } // still holding the OK that opened setup
      if (BACK[k] && !(k === 8 && document.activeElement === addr)) {
        e.preventDefault();
        if (base) closeSetup(); else exitApp();
      } else if ((k === 13 || k === 65376) && document.activeElement === addr) { // 65376 = Tizen keyboard "Done"
        e.preventDefault();
        connect();
      } else if (k === 40 && document.activeElement === addr) { e.preventDefault(); connectBtn.focus(); }
      else if (k === 38 && document.activeElement === connectBtn) { e.preventDefault(); addr.focus(); }
      return;
    }
    if (BACK[k]) { e.preventDefault(); exitApp(); }
    else if (RED[k]) { e.preventDefault(); openSetup(); }
    else if (OK[k] && !holdTimer && !held) {
      // Hold OK for 2 seconds to change the address; a short press reloads.
      holdTimer = setTimeout(function () { holdTimer = null; held = true; openSetup(); }, 2000);
    }
  });
  document.addEventListener('keyup', function (e) {
    if (!OK[e.keyCode]) return;
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
      if (!setupOpen) { offline = false; frame.src = 'about:blank'; setTimeout(start, 100); }
    }
    held = false;
  });
  // If focus wanders into the frame (LG Magic Remote pointer), pull it back so keys reach the shell.
  setInterval(function () { if (setupOpen) return; if (document.activeElement === frame) frame.blur(); window.focus(); }, 2000);
  try { window.tizen.tvinputdevice.registerKey('ColorF0Red'); } catch (e) { /* not Tizen */ }

  if (window.PalmServiceBridge) webosKeepAwake();
  if (window.tizen || window.webapis) tizenKeepAwake();
  start();
})();
