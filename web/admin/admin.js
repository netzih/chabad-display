// Display admin — vanilla JS, saves automatically.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Shabbat'];
  let state = null;     // { settings, events, slideTypes, org }
  let saveTimer = null;

  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
    return el;
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, { credentials: 'same-origin', ...opts, headers: { 'X-Admin': '1', ...(opts.headers || {}) } });
    const body = await res.json().catch(() => ({}));
    if (res.status === 401 && body.error === 'login') { showLogin(); throw new Error('login'); }
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    return body;
  }

  function status(text, cls) { const s = $('#status'); s.textContent = text; s.style.color = cls === 'err' ? '#ff9b85' : ''; }

  function save() {
    clearTimeout(saveTimer);
    status('Saving…');
    saveTimer = setTimeout(async () => {
      try {
        await api('/admin/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state.settings) });
        status('Saved ✓');
      } catch (e) { if (e.message !== 'login') status('Not saved: ' + e.message, 'err'); }
    }, 500);
  }

  async function uploadFile(file) {
    if (!file) return null;
    if (file.size > 15 * 1024 * 1024) { alert('That image is larger than 15 MB.'); return null; }
    status('Uploading…');
    try {
      const r = await api('/admin/api/upload', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
      status('Uploaded');
      return r.url;
    } catch (e) { status('Upload failed: ' + e.message, 'err'); return null; }
  }

  // ---------- events ----------
  function evSettings(id) {
    const all = state.settings.events || (state.settings.events = {});
    return all[id] || (all[id] = { hidden: false, flyer: 'auto', blurb: '' });
  }

  function renderEvents() {
    const box = $('#events');
    box.replaceChildren();
    if (!state.events.length) box.append(h('p', { class: 'hint' }, 'No upcoming events found in CiviCRM.'));
    for (const ev of state.events) {
      const es = evSettings(ev.id);
      const flyer = es.flyer === 'off' ? null : (es.flyer && es.flyer !== 'auto' ? es.flyer : ev.detectedFlyer);
      const shownFlyer = es.flyer && es.flyer.startsWith('/uploads/') ? es.flyer : ev.detectedFlyer;
      const card = h('div', { class: 'card' + (es.hidden ? ' off' : '') });
      card.append(h('div', { class: 'thumb', style: shownFlyer ? `background-image:url("${shownFlyer}")` : '' }, shownFlyer ? '' : 'No flyer'));
      const body = h('div');
      body.append(
        h('h3', {}, ev.title, ev.recurring ? h('span', { class: 'tag' }, 'weekly') : null),
        h('div', { class: 'meta' }, `${ev.day} · ${ev.time}${ev.location ? ' · ' + ev.location : ''}`),
      );
      const showT = h('input', { type: 'checkbox', checked: !es.hidden, onchange: (e) => { es.hidden = !e.target.checked; save(); renderEvents(); } });
      const flyerT = h('input', { type: 'checkbox', checked: !!flyer, disabled: !shownFlyer || es.hidden,
        onchange: (e) => { es.flyer = e.target.checked ? (es.flyer && es.flyer.startsWith('/uploads/') ? es.flyer : 'auto') : 'off'; save(); renderEvents(); } });
      body.append(h('div', { class: 'toggles' },
        h('label', { class: 'switch' }, showT, 'Show on TV'),
        h('label', { class: 'switch' }, flyerT, 'Show flyer spotlight')));
      const actions = h('div', { class: 'actions' },
        h('label', { class: 'btn small light file' }, shownFlyer ? 'Upload a different flyer' : 'Upload a flyer',
          h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', onchange: async (e) => {
            const url = await uploadFile(e.target.files[0]);
            if (url) { es.flyer = url; save(); renderEvents(); }
          } })));
      if (es.flyer && es.flyer.startsWith('/uploads/')) {
        actions.append(h('button', { class: 'btn small danger', onclick: () => { es.flyer = 'auto'; save(); renderEvents(); } },
          ev.detectedFlyer ? 'Use the CiviCRM flyer' : 'Remove uploaded flyer'));
      }
      if (ev.url) actions.append(h('a', { class: 'btn small light', href: ev.url, target: '_blank', rel: 'noopener' }, 'Event page ↗'));
      body.append(actions);
      if (shownFlyer) {
        const ta = h('textarea', { placeholder: ev.autoBlurb || 'Short description shown next to the flyer', maxlength: 600,
          oninput: (e) => { es.blurb = e.target.value; save(); } });
        ta.value = es.blurb || '';
        body.append(h('details', { open: !!es.blurb }, h('summary', {}, 'Spotlight description (leave empty to use CiviCRM’s)'), ta));
      }
      card.append(body);
      box.append(card);
    }
  }

  // ---------- slides ----------
  function renderSlides() {
    const s = state.settings.slides;
    const all = Object.keys(state.slideTypes);
    const ordered = [...s.order, ...all.filter((k) => !s.order.includes(k))];
    const box = $('#slides');
    box.replaceChildren();
    ordered.forEach((k, i) => {
      const on = s.order.includes(k);
      const move = (dir) => {
        const list = ordered.slice();
        const j = i + dir;
        if (j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]];
        s.order = list.filter((x) => s.order.includes(x));
        save(); renderSlides();
      };
      box.append(h('div', { class: 'slide' + (on ? '' : ' off') },
        h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => {
          s.order = e.target.checked ? ordered.filter((x) => x === k || s.order.includes(x)) : s.order.filter((x) => x !== k);
          save(); renderSlides();
        } })),
        h('span', { class: 'name' }, state.slideTypes[k]),
        h('button', { class: 'arrow', title: 'Move up', onclick: () => move(-1) }, '↑'),
        h('button', { class: 'arrow', title: 'Move down', onclick: () => move(1) }, '↓')));
    });
    $('#sec').value = s.seconds;
    $('#spotsec').value = s.spotlightSeconds;
    $('#study').checked = state.settings.studyCard !== false;
  }

  // ---------- announcements ----------
  function renderAnnouncements() {
    const list = state.settings.announcements || (state.settings.announcements = []);
    const box = $('#announcements');
    box.replaceChildren();
    if (!list.length) box.append(h('p', { class: 'hint' }, 'No announcements yet.'));
    list.forEach((a, i) => {
      const field = (label, key, el) => { el.value = a[key] || ''; el.addEventListener('input', () => { a[key] = el.value; save(); }); return h('label', {}, label, el); };
      const card = h('div', { class: 'card' + (a.hidden ? ' off' : '') });
      card.append(h('div', { class: 'thumb', style: a.image ? `background-image:url("${a.image}")` : '' }, a.image ? '' : 'No image'));
      card.append(h('div', { class: 'fields' },
        field('Title', 'title', h('input', { maxlength: 120 })),
        field('Text', 'body', h('textarea', { maxlength: 800 })),
        h('div', { class: 'grid2' }, field('Show from (optional)', 'start', h('input', { type: 'date' })), field('Until (optional)', 'end', h('input', { type: 'date' }))),
        h('div', { class: 'actions' },
          h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: !a.hidden, onchange: (e) => { a.hidden = !e.target.checked; save(); renderAnnouncements(); } }), 'Show on TV'),
          h('label', { class: 'btn small light file' }, a.image ? 'Change image' : 'Add image',
            h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', onchange: async (e) => {
              const url = await uploadFile(e.target.files[0]); if (url) { a.image = url; save(); renderAnnouncements(); }
            } })),
          a.image ? h('button', { class: 'btn small danger', onclick: () => { a.image = ''; save(); renderAnnouncements(); } }, 'Remove image') : null,
          h('button', { class: 'btn small danger', onclick: () => { if (confirm('Delete this announcement?')) { list.splice(i, 1); save(); renderAnnouncements(); } } }, 'Delete'))));
      box.append(card);
    });
  }

  // ---------- services ----------
  function renderServices() {
    const list = state.settings.services || (state.settings.services = []);
    const box = $('#services');
    box.replaceChildren();
    list.forEach((v, i) => {
      const bind = (el, key, num) => { el.value = v[key] ?? ''; el.addEventListener('input', () => { v[key] = num ? +el.value : el.value; save(); }); return el; };
      const day = bind(h('select', {}, DAYS.map((d, n) => h('option', { value: String(n) }, d))), 'weekday', true);
      box.append(h('div', { class: 'card noimg' + (v.hidden ? ' off' : '') }, h('div', { class: 'fields' },
        h('div', { class: 'grid4' },
          h('label', {}, 'Name', bind(h('input', { maxlength: 80 }), 'title')),
          h('label', {}, 'Day', day),
          h('label', {}, 'Time', bind(h('input', { type: 'time' }), 'time')),
          h('label', {}, 'Minutes', bind(h('input', { type: 'number', min: 15, max: 600 }), 'durationMinutes', true))),
        h('label', {}, 'Location', bind(h('input', { maxlength: 120 }), 'location')),
        h('div', { class: 'actions' },
          h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: !v.hidden, onchange: (e) => { v.hidden = !e.target.checked; save(); renderServices(); } }), 'Show on TV'),
          h('button', { class: 'btn small danger', onclick: () => { if (confirm('Delete this service?')) { list.splice(i, 1); save(); renderServices(); } } }, 'Delete')))));
    });
  }

  // ---------- portrait ----------
  function renderPortrait() {
    const p = state.settings.portrait || (state.settings.portrait = {});
    $('#portrait-img').src = (p.image && p.image.startsWith('/') ? '' : '/') + (p.image || 'img/rebbe.jpg');
    $('#cap1').value = p.caption || '';
    $('#cap2').value = p.subcaption || '';
  }

  function renderAll() {
    $('#org').textContent = state.org?.name || 'Display';
    renderEvents(); renderSlides(); renderAnnouncements(); renderServices(); renderPortrait();
  }

  // ---------- wiring ----------
  $('#tabs').addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b === t));
    document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== t.dataset.tab; });
  });
  $('#sec').addEventListener('input', (e) => { state.settings.slides.seconds = +e.target.value; save(); });
  $('#spotsec').addEventListener('input', (e) => { state.settings.slides.spotlightSeconds = +e.target.value; save(); });
  $('#study').addEventListener('change', (e) => { state.settings.studyCard = e.target.checked; save(); });
  $('#add-ann').addEventListener('click', () => { state.settings.announcements.push({ title: '', body: '', image: '', start: '', end: '', hidden: false }); renderAnnouncements(); });
  $('#add-svc').addEventListener('click', () => { state.settings.services.push({ title: 'Services', weekday: 6, time: '10:00', durationMinutes: 120, location: '', hidden: false }); save(); renderServices(); });
  $('#cap1').addEventListener('input', (e) => { state.settings.portrait.caption = e.target.value; save(); });
  $('#cap2').addEventListener('input', (e) => { state.settings.portrait.subcaption = e.target.value; save(); });
  $('#portrait-file').addEventListener('change', async (e) => {
    const url = await uploadFile(e.target.files[0]); if (url) { state.settings.portrait.image = url; save(); renderPortrait(); }
  });
  $('#logout').addEventListener('click', async () => { await api('/admin/api/logout', { method: 'POST' }).catch(() => {}); showLogin(); });

  function showLogin() { $('#app').hidden = true; $('#login').hidden = false; $('#password').focus(); }
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#login-error').textContent = '';
    try {
      await api('/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#password').value }) });
      $('#password').value = '';
      await load();
    } catch (err) { $('#login-error').textContent = err.message === 'login' ? 'Wrong password.' : err.message; }
  });

  async function load() {
    try {
      state = await api('/admin/api/state');
      $('#login').hidden = true; $('#app').hidden = false;
      renderAll();
    } catch (e) {
      if (e.message !== 'login') { showLogin(); $('#login-error').textContent = e.message; }
    }
  }
  load();
})();
