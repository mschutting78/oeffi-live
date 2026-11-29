import * as api from './hafas.js';
import { REFRESH_SECONDS } from './config.js';
import { PRESETS } from './presets.js';

// Bei jeder Änderung erhöhen (gleiche Zahl wie in sw.js)
const APP_VERSION = 10;

const main = document.getElementById('main');
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const TZ = 'Europe/Vienna';
const timeFmt = new Intl.DateTimeFormat('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const secFmt = new Intl.DateTimeFormat('de-AT', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: TZ });
const dayFmt = new Intl.DateTimeFormat('de-AT', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: TZ });
const longDayFmt = new Intl.DateTimeFormat('de-AT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ });
const hourFmt = new Intl.DateTimeFormat('de-AT', { hour: 'numeric', hourCycle: 'h23', timeZone: TZ });
const fmtTime = (d) => (d ? timeFmt.format(d) : '–');
// Dauer als hh:mm, z. B. 00:56 oder 02:14
const fmtDur = (m) => (m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
const durHtml = (m) => (m == null ? '' : `<span class="dur" title="Fahrtdauer">${ICON.clock}${fmtDur(m)}</span>`);
const sameDay = (a, b) => dayFmt.format(a) === dayFmt.format(b);

// ---------- Symbole ----------
const ICON = {
  star: '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>',
  swap: '<svg viewBox="0 0 24 24"><path d="M7 4v16M7 4L3.5 7.5M7 4l3.5 3.5M17 20V4M17 20l-3.5-3.5M17 20l3.5-3.5"/></svg>',
  board: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="3"/><path d="M8 10h8M8 14h5"/></svg>',
  route: '<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="18" r="2.2"/><path d="M8.5 6H15a3.5 3.5 0 010 7H9a3.5 3.5 0 000 7h6.5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="20" height="20" style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z"/></svg>',
  auto: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 010 16z" fill="currentColor"/></svg>',
};

// ---------- Speicher (nur lokal im Browser) ----------
const store = {
  get(key, def) {
    try { const v = localStorage.getItem('oeffi.' + key); return v ? JSON.parse(v) : def; } catch { return def; }
  },
  set(key, val) {
    try { localStorage.setItem('oeffi.' + key, JSON.stringify(val)); } catch { /* privat/blockiert */ }
  },
};
const slim = (l) => ({ lid: l.lid, name: l.name });
const slimRoute = (r) => ({
  from: slim(r.from), to: slim(r.to),
  ...(r.alt?.lid ? { alt: { for: r.alt.for === 'to' ? 'to' : 'from', ...slim(r.alt) } } : {}),
});
function getFavs() {
  const f = store.get('favs', {});
  return { stations: f.stations || [], routes: f.routes || [] };
}
const saveFavs = (f) => store.set('favs', f);
const isFavStation = (lid) => getFavs().stations.some((s) => s.lid === lid);
function toggleFavStation(loc) {
  const f = getFavs();
  const i = f.stations.findIndex((s) => s.lid === loc.lid);
  if (i >= 0) f.stations.splice(i, 1); else f.stations.push(slim(loc));
  saveFavs(f);
  return i < 0;
}
const routeKey = (r) => `${r.from.lid}|${r.to.lid}`;
const routeIndex = (f, a, b) => f.routes.findIndex((r) => r.from.lid === a.lid && r.to.lid === b.lid);
const isFavRoute = (a, b) => routeIndex(getFavs(), a, b) >= 0;
function toggleFavRoute(a, b) {
  const f = getFavs();
  const i = routeIndex(f, a, b);
  if (i >= 0) f.routes.splice(i, 1); else f.routes.push({ from: slim(a), to: slim(b) });
  saveFavs(f);
  return i < 0;
}
function mergeFavs(src) {
  const f = getFavs();
  (src.stations || []).forEach((s) => { if (!f.stations.some((x) => x.lid === s.lid)) f.stations.push(slim(s)); });
  (src.routes || []).forEach((r) => { if (routeIndex(f, r.from, r.to) < 0) f.routes.push(slimRoute(r)); });
  saveFavs(f);
}
function presetsMissing() {
  const f = getFavs();
  return PRESETS.stations.some((s) => !f.stations.some((x) => x.lid === s.lid))
    || PRESETS.routes.some((r) => routeIndex(f, r.from, r.to) < 0);
}
function addRecent(loc) {
  const list = store.get('recent', []).filter((l) => l.lid !== loc.lid);
  list.unshift(slim(loc));
  store.set('recent', list.slice(0, 8));
}
// Anzeige-Zustand je Strecke: umgedreht (rev) / Alternative aktiv (alt)
const getRouteState = (r) => store.get('routeState', {})[routeKey(r)] || { rev: false, alt: false };
function setRouteState(r, st) {
  const all = store.get('routeState', {});
  all[routeKey(r)] = st;
  store.set('routeState', all);
}
function effectiveRoute(r, st = getRouteState(r)) {
  let a = st.alt && r.alt?.for === 'from' ? r.alt : r.from;
  let b = st.alt && r.alt?.for === 'to' ? r.alt : r.to;
  if (st.rev) [a, b] = [b, a];
  return { from: slim(a), to: slim(b) };
}
// "Klagenfurt Ramsauer Straße" statt "Klagenfurt Hbf" → "Ramsauer Straße statt Hbf"
function altLabel(r) {
  const orig = r.alt.for === 'to' ? r.to.name : r.from.name;
  const a = r.alt.name.split(' ');
  const o = orig.split(' ');
  let i = 0;
  while (i < a.length - 1 && i < o.length - 1 && a[i] === o[i]) i++;
  return `${a.slice(i).join(' ')} statt ${o.slice(i).join(' ')}`;
}
// Beim allerersten Start die Standard-Favoriten übernehmen
if (!store.get('initialized', false)) {
  mergeFavs(PRESETS);
  store.set('initialized', true);
}

// ---------- Farbschema & Uhr ----------
const themeBtn = document.getElementById('theme');
// Ohne eigene Wahl folgt die App der Handy-Einstellung; der Schalter legt hell/dunkel fest.
const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
function applyTheme() {
  const t = store.get('theme', 'auto');
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && systemDark());
  themeBtn.setAttribute('aria-checked', String(dark));
  themeBtn.title = dark ? 'Zu hell wechseln' : 'Zu dunkel wechseln';
  $$('meta[name="theme-color"]').forEach((m) => { m.content = dark ? '#07080c' : '#f2f3f7'; m.removeAttribute('media'); });
}
themeBtn.addEventListener('click', () => {
  const dark = themeBtn.getAttribute('aria-checked') === 'true';
  store.set('theme', dark ? 'light' : 'dark');
  applyTheme();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
applyTheme();

const clockEl = document.getElementById('clock');
const tick = () => { clockEl.textContent = fmtTime(new Date()); };
tick();
setInterval(tick, 10000);

// ---------- automatische Aktualisierung ----------
let refreshTimer = null;
let refreshFn = null;
function setRefresh(fn, seconds = REFRESH_SECONDS) {
  clearInterval(refreshTimer);
  refreshFn = fn;
  refreshTimer = fn ? setInterval(() => { if (!document.hidden) fn(); }, seconds * 1000) : null;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && refreshFn) refreshFn(); });

// ---------- Router ----------
function parseHash() {
  const h = location.hash.slice(1) || '/';
  const [path, qs] = h.split('?');
  return { path, params: new URLSearchParams(qs || '') };
}
const href = (path, params = {}) => {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== ''));
  const qs = new URLSearchParams(clean).toString();
  return '#' + path + (qs ? '?' + qs : '');
};
const go = (path, params) => { location.hash = href(path, params); };
const routeHref = (r) => href('/route', { from: r.from.lid, fromName: r.from.name, to: r.to.lid, toName: r.to.name });

function render() {
  setRefresh(null);
  const { path, params } = parseHash();
  const tab = path === '/board' ? 'board' : path === '/route' ? 'route' : 'home';
  $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  window.scrollTo(0, 0);
  main.style.animation = 'none';
  void main.offsetWidth; // Einblend-Animation neu starten
  main.style.animation = '';
  if (path === '/board') renderBoard(params);
  else if (path === '/route') renderRoute(params);
  else if (path === '/import') renderImport(params);
  else renderHome();
}
window.addEventListener('hashchange', render);

// ---------- Darstellungs-Bausteine ----------
const lineBadge = (line) => `<span class="line t-${esc(line.type)}" title="${esc(line.longName || '')}">${esc(line.name)}</span>`;
const pfLabel = (line) => (['bus', 'tram', 'sev'].includes(line.type) ? 'Steig' : 'Gleis');

function delayChip(ev) {
  if (!ev) return '';
  if (ev.cancelled) return '<span class="chip bad">Ausfall</span>';
  if (ev.delay == null) return '';
  if (ev.delay <= 0) return `<span class="chip ok">${ev.delay < 0 ? fmtTime(ev.realtime) : 'pünktlich'}</span>`;
  return `<span class="chip ${ev.delay >= 5 ? 'bad' : 'warn'}">+${ev.delay}′ · ${fmtTime(ev.realtime)}</span>`;
}

function rtLine(ev) {
  if (!ev) return '';
  if (ev.cancelled) return '<span style="color:var(--bad)">Ausfall</span>';
  if (ev.delay == null) return '';
  if (ev.delay <= 0) return `<span style="color:var(--ok)">${ev.delay < 0 ? fmtTime(ev.realtime) : 'pünktlich'}</span>`;
  return `<span style="color:var(${ev.delay >= 5 ? '--bad' : '--warn'})">+${ev.delay}′ · ${fmtTime(ev.realtime)}</span>`;
}

function countdownHtml(ev) {
  if (!ev || (!ev.planned && !ev.realtime)) return '<div class="cd"></div>';
  if (ev.cancelled) return '<div class="cd verylate"><b>✕</b><small>Ausfall</small></div>';
  const t = ev.realtime || ev.planned;
  const m = Math.floor((t - Date.now()) / 60000);
  const cls = ev.delay >= 5 ? 'verylate' : ev.delay >= 2 ? 'late' : '';
  if (m <= 0) return '<div class="cd now"><b>jetzt</b></div>';
  if (m < 60) return `<div class="cd ${cls}"><b>${m}</b><small>min</small></div>`;
  return `<div class="cd ${cls}"><b style="font-size:17px">${fmtTime(t)}</b></div>`;
}

function platformHtml(ev, label) {
  if (!ev?.platform) return '';
  const word = /^\d/.test(ev.platform) ? label + ' ' : '';
  return `<span class="${ev.platformChanged ? 'pf-changed' : ''}">${word}${esc(ev.platform)}${ev.platformChanged ? ' ⇄' : ''}</span>`;
}

function messagesHtml(msgs, max = 3) {
  return (msgs || []).slice(0, max).map((m) => `
    <details class="msg"><summary>${esc(m.head || 'Hinweis')}</summary>${m.text ? `<p>${esc(m.text)}</p>` : ''}</details>`).join('');
}

function depRow(d) {
  const parts = [`<span>${fmtTime(d.planned)}</span>`, delayChip(d), platformHtml(d, pfLabel(d.line))].filter(Boolean);
  return `
  <li class="dep ${d.cancelled ? 'is-cncl' : ''}">
    ${lineBadge(d.line)}
    <div class="dep-main">
      <div class="dep-dir">${esc(d.direction || '')}</div>
      <div class="dep-sub">${parts.join('<span class="sep">·</span>')}</div>
      ${messagesHtml(d.messages, 2)}
    </div>
    ${countdownHtml(d)}
  </li>`;
}

const skelRows = (n) => Array.from({ length: n }, () => `
  <div class="skel"><i class="b"></i><div class="two"><i></i><i></i></div><i class="b"></i></div>`).join('');
const skeleton = (n = 5) => `<div class="card">${skelRows(n)}</div>`;

function setStatus(el, html, isError = false) {
  el.classList.toggle('error', isError);
  el.innerHTML = html;
}
const liveStatus = (auto) => `<span class="live ${auto ? '' : 'paused'}">${auto ? 'LIVE' : 'FAHRPLAN'}</span><span>Stand ${secFmt.format(new Date())}</span>`;
const fromLocalInput = (v) => (v ? new Date(v) : new Date());

// ---------- Haltestellen-Eingabe mit Vorschlägen ----------
function stationInput(container, { placeholder, value = '', onSelect, autofocus = false, label, dot = '' }) {
  container.innerHTML = `
    <div class="ac">
      <label class="search">
        ${dot ? `<span class="dot ${dot}"></span>` : ICON.search}
        <input type="search" placeholder="${esc(placeholder)}" value="${esc(value)}" aria-label="${esc(label || placeholder)}"
          autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search">
      </label>
      <ul class="ac-list" role="listbox" hidden></ul>
    </div>`;
  const input = $('input', container);
  const list = $('ul', container);
  let items = [];
  let active = -1;
  let timer = null;
  let seq = 0;

  function show(arr, labelText = '') {
    items = arr;
    active = -1;
    list.innerHTML = (labelText && arr.length ? `<li class="ac-label">${esc(labelText)}</li>` : '')
      + arr.map((l, i) => `<li role="option" data-i="${i}"><span>${esc(l.name)}</span>${l.distance != null ? `<small>${l.distance} m</small>` : ''}</li>`).join('');
    list.hidden = arr.length === 0;
  }
  function showMessage(text) {
    items = [];
    list.innerHTML = `<li class="ac-label">${esc(text)}</li>`;
    list.hidden = false;
  }
  function suggestions() {
    const seen = new Set();
    const merged = [...getFavs().stations, ...store.get('recent', [])].filter((l) => !seen.has(l.lid) && seen.add(l.lid));
    show(merged.slice(0, 8), 'Favoriten & zuletzt');
  }
  function mark() {
    $$('li[data-i]', list).forEach((li) => li.setAttribute('aria-selected', String(+li.dataset.i === active)));
  }
  function pick(i) {
    const loc = items[i];
    if (!loc) return;
    input.value = loc.name;
    list.hidden = true;
    addRecent(loc);
    input.blur();
    onSelect(loc);
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { suggestions(); return; }
    timer = setTimeout(async () => {
      const my = ++seq;
      try {
        const res = await api.searchStations(q);
        if (my === seq && document.activeElement === input) {
          if (res.length) show(res); else showMessage('Keine Haltestelle gefunden');
        }
      } catch (e) {
        if (my === seq) showMessage(e.message);
      }
    }, 250);
  });
  input.addEventListener('focus', () => {
    if (input.value.trim().length < 2) suggestions(); else input.select();
  });
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 150));
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    e.preventDefault();
    pick(+li.dataset.i);
  });
  input.addEventListener('keydown', (e) => {
    if (list.hidden || !items.length) return;
    if (e.key === 'ArrowDown') { active = Math.min(items.length - 1, active + 1); mark(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); mark(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(active >= 0 ? active : 0); }
    else if (e.key === 'Escape') { list.hidden = true; }
  });
  if (autofocus) setTimeout(() => input.focus(), 50);
  return input;
}

// ---------- Ansicht: Abfahrten / Ankünfte ----------
function renderBoard(params) {
  const lid = params.get('lid');
  const name = params.get('name') || '';
  const type = params.get('type') === 'ARR' ? 'ARR' : 'DEP';
  const when = params.get('when') || '';
  const nav = (over) => go('/board', { lid, name, type, when, ...over });
  document.title = name ? `${name} · Öffi Live` : 'Abfahrten · Öffi Live';

  main.innerHTML = `
    ${lid ? `
      <section class="hero">
        <h1>${esc(name)}</h1>
        <div class="hero-sub">${type === 'DEP' ? 'Abfahrten' : 'Ankünfte'} · ${when ? esc(dayFmt.format(new Date(when)) + ' ' + fmtTime(new Date(when))) : 'ab jetzt'}</div>
        <button class="icon-btn star" id="fav" aria-pressed="${isFavStation(lid)}" aria-label="Als Favorit speichern">${ICON.star}</button>
      </section>
      <div style="height:12px"></div>` : `
      <div class="greet" style="margin-bottom:14px"><h1>Abfahrten</h1><p>Live-Tafel für jede Haltestelle</p></div>`}
    <div class="card pad">
      <div id="st"></div>
      <div class="row">
        <div class="seg" role="group" aria-label="Abfahrt oder Ankunft">
          <button data-type="DEP" aria-pressed="${type === 'DEP'}">Abfahrt</button>
          <button data-type="ARR" aria-pressed="${type === 'ARR'}">Ankunft</button>
        </div>
        <input type="datetime-local" class="time-input" id="when" value="${esc(when)}" aria-label="Zeitpunkt">
        ${when ? '<button class="link-btn" id="now">Jetzt</button>' : ''}
      </div>
    </div>
    <div class="status" id="status"></div>
    <div id="out"></div>`;

  stationInput($('#st'), {
    placeholder: lid ? 'Andere Haltestelle …' : 'Haltestelle suchen …', value: lid ? '' : name, autofocus: !lid, label: 'Haltestelle',
    onSelect: (loc) => go('/board', { lid: loc.lid, name: loc.name, type, when }),
  });
  $$('.seg button').forEach((b) => b.addEventListener('click', () => nav({ type: b.dataset.type })));
  $('#when').addEventListener('change', (e) => nav({ when: e.target.value }));
  $('#now')?.addEventListener('click', () => nav({ when: '' }));
  $('#fav')?.addEventListener('click', (e) => {
    e.currentTarget.setAttribute('aria-pressed', String(toggleFavStation({ lid, name })));
  });

  const out = $('#out');
  const status = $('#status');
  if (!lid) {
    out.innerHTML = '<div class="empty"><span class="big-ico">🚉</span>Haltestelle eingeben, z. B. „Klagenfurt Hbf“, „Graz Jakominiplatz“ oder „Villach Hbf“.</div>';
    return;
  }

  out.innerHTML = skeleton(7);
  async function load() {
    try {
      const items = await api.departures(lid, { type, when: fromLocalInput(when) });
      out.innerHTML = items.length
        ? `<div class="card"><ul class="deps">${items.map(depRow).join('')}</ul></div>`
        : '<div class="empty"><span class="big-ico">🌙</span>Keine Fahrten im gewählten Zeitraum.</div>';
      setStatus(status, liveStatus(!when));
    } catch (e) {
      setStatus(status, esc(e.message), true);
      if (out.querySelector('.skel')) out.innerHTML = '';
    }
  }
  load();
  if (!when) setRefresh(load);
}

// ---------- Ansicht: Verbindungen ----------
function chainHtml(j) {
  return j.legs.map((l) => {
    if (l.type === 'ride') return lineBadge(l.line);
    if (l.type === 'walk' && l.duration) return `<span class="walk">🚶${l.duration}′</span>`;
    return '';
  }).filter(Boolean).join('<span class="arrow">›</span>');
}

function stopLine(st, which, label) {
  const ev = which === 'dep' ? st.dep : st.arr;
  return `
    <div class="stopline">
      <span class="tm"><b>${fmtTime(ev?.planned)}</b>${delayChip(ev)}</span>
      <span class="nm">${esc(st.stop?.name || '')}</span>
      <span class="pf">${platformHtml(ev, label)}</span>
    </div>`;
}

function legsHtml(j) {
  return j.legs.map((l) => {
    if (l.type === 'ride') {
      const label = pfLabel(l.line);
      const inter = l.stops.length ? `
        <details class="inter"><summary>${l.stops.length} Zwischenhalt${l.stops.length > 1 ? 'e' : ''}</summary>
          <ul>${l.stops.map((s) => {
            const ev = s.dep || s.arr;
            return `<li><span>${fmtTime(ev?.planned)} ${ev?.delay > 0 ? `<b style="color:var(${ev.delay >= 5 ? '--bad' : '--warn'})">+${ev.delay}</b>` : ''}</span><span>${esc(s.stop?.name || '')}</span></li>`;
          }).join('')}</ul>
        </details>` : '';
      return `
        <div class="leg ride t-${esc(l.line.type)}">
          ${stopLine(l.from, 'dep', label)}
          <div class="leg-title">${lineBadge(l.line)}<span class="dir">→ ${esc(l.direction || '')}</span>${l.cancelled ? '<span class="chip bad">Fällt aus</span>' : ''}</div>
          ${inter}
          ${stopLine(l.to, 'arr', label)}
          ${messagesHtml(l.messages)}
        </div>`;
    }
    if (l.type === 'transfer') return `<div class="leg walk">↔ Umstieg${l.duration ? ` · ${l.duration} min` : ''}</div>`;
    return `<div class="leg walk">🚶 Fußweg${l.duration ? ` ${l.duration} min` : ''}${l.distance ? ` · ${l.distance} m` : ''}</div>`;
  }).join('');
}

function journeyCard(j, idx, open) {
  const dep = j.from.dep;
  const arr = j.to.arr;
  const dayNote = dep?.planned && !sameDay(dep.planned, new Date()) ? `${dayFmt.format(dep.planned)} · ` : '';
  return `
    <article class="card jny ${j.cancelled ? 'is-cncl' : ''}">
      <button class="jny-head" data-idx="${idx}" aria-expanded="${open}">
        <div class="tl">
          <div><div class="tl-time">${fmtTime(dep?.planned)}</div><div class="tl-rt">${rtLine(dep)}</div><div class="mini-dur">${durHtml(j.duration)}</div></div>
          <div class="tl-mid"></div>
          <div><div class="tl-time arr">${fmtTime(arr?.planned)}</div><div class="tl-rt arr">${rtLine(arr)}</div></div>
        </div>
        <div class="jny-foot">
          <div class="chain">${chainHtml(j)}</div>
          <span class="jny-meta">${dayNote}${j.changes === 0 ? 'direkt' : `${j.changes}× umst.`}<span class="chev">⌄</span></span>
        </div>
        ${j.cancelled ? '<div style="margin-top:8px"><span class="chip bad">Teilausfall – Details ansehen</span></div>' : ''}
      </button>
      <div class="legs" ${open ? '' : 'hidden'}>${legsHtml(j)}</div>
    </article>`;
}

function renderRoute(params) {
  const from = params.get('from') ? { lid: params.get('from'), name: params.get('fromName') || '' } : null;
  const to = params.get('to') ? { lid: params.get('to'), name: params.get('toName') || '' } : null;
  const arrival = params.get('arr') === '1';
  const when = params.get('when') || '';
  const state = { from, to };
  const nav = (over = {}) => {
    const p = { ...state, arrival, when, ...over };
    go('/route', {
      from: p.from?.lid, fromName: p.from?.name, to: p.to?.lid, toName: p.to?.name,
      arr: p.arrival ? '1' : '', when: p.when,
    });
  };
  document.title = from && to ? `${from.name} → ${to.name} · Öffi Live` : 'Verbindung · Öffi Live';

  main.innerHTML = `
    ${from && to ? '' : '<div class="greet" style="margin-bottom:14px"><h1>Verbindung</h1><p>Von A nach B – mit Echtzeit</p></div>'}
    <section class="card pad route-form">
      <div class="route-fields">
        <div id="from"></div>
        <div id="to"></div>
        <div class="route-tools">
          <button class="icon-btn swap" id="swap" aria-label="Start und Ziel tauschen" title="Tauschen">${ICON.swap}</button>
        </div>
      </div>
      <div class="row">
        <div class="seg" role="group" aria-label="Abfahrts- oder Ankunftszeit">
          <button data-arr="0" aria-pressed="${!arrival}">Ab</button>
          <button data-arr="1" aria-pressed="${arrival}">An</button>
        </div>
        <input type="datetime-local" class="time-input" id="when" value="${esc(when)}" aria-label="Zeitpunkt">
        ${when ? '<button class="link-btn" id="now">Jetzt</button>' : ''}
        ${from && to ? `<button class="icon-btn star" id="fav" aria-pressed="${isFavRoute(from, to)}" aria-label="Strecke als Favorit speichern" title="Favorit">${ICON.star}</button>` : ''}
      </div>
    </section>
    <div class="status" id="status"></div>
    <div id="out"></div>`;

  stationInput($('#from'), {
    placeholder: 'Von …', value: from?.name, autofocus: !from, label: 'Start', dot: 'dot-from',
    onSelect: (loc) => { state.from = loc; if (state.to) nav(); else $('#to input').focus(); },
  });
  stationInput($('#to'), {
    placeholder: 'Nach …', value: to?.name, autofocus: !!from && !to, label: 'Ziel', dot: 'dot-to',
    onSelect: (loc) => { state.to = loc; if (state.from) nav(); },
  });
  $('#swap').addEventListener('click', (e) => {
    e.currentTarget.classList.add('spin');
    setTimeout(() => nav({ from: state.to, to: state.from }), 200);
  });
  $$('.seg button').forEach((b) => b.addEventListener('click', () => nav({ arrival: b.dataset.arr === '1' })));
  $('#when').addEventListener('change', (e) => nav({ when: e.target.value }));
  $('#now')?.addEventListener('click', () => nav({ when: '' }));
  $('#fav')?.addEventListener('click', (e) => {
    e.currentTarget.setAttribute('aria-pressed', String(toggleFavRoute(from, to)));
  });

  const out = $('#out');
  const status = $('#status');
  if (!from || !to) {
    out.innerHTML = '<div class="empty"><span class="big-ico">🧭</span>Start und Ziel wählen – Verbindungen erscheinen mit Live-Verspätungen.</div>';
    return;
  }

  let list = [];
  let later = null;
  let earlier = null;
  const opened = new Set();

  function draw() {
    out.innerHTML = list.length ? `
      ${earlier ? '<div class="pager"><button class="btn ghost" id="earlier">↑ Frühere Verbindungen</button></div>' : ''}
      ${list.map((j, i) => journeyCard(j, i, opened.has(i))).join('')}
      ${later ? '<div class="pager"><button class="btn ghost" id="later">↓ Spätere Verbindungen</button></div>' : ''}`
      : '<div class="empty"><span class="big-ico">🤷</span>Keine Verbindungen gefunden.</div>';
    $$('.jny-head', out).forEach((b) => b.addEventListener('click', () => {
      const i = +b.dataset.idx;
      if (opened.has(i)) opened.delete(i); else opened.add(i);
      b.setAttribute('aria-expanded', String(opened.has(i)));
      b.nextElementSibling.hidden = !opened.has(i);
    }));
    $('#later', out)?.addEventListener('click', () => page('later'));
    $('#earlier', out)?.addEventListener('click', () => page('earlier'));
  }

  async function load() {
    try {
      const res = await api.journeys(from.lid, to.lid, { when: fromLocalInput(when), arrival });
      list = res.journeys;
      later = res.later;
      earlier = res.earlier;
      draw();
      setStatus(status, liveStatus(!when));
    } catch (e) {
      setStatus(status, esc(e.message), true);
      out.innerHTML = '';
    }
  }

  async function page(dir) {
    setRefresh(null); // beim Blättern keine automatische Aktualisierung mehr
    try {
      const res = await api.journeys(from.lid, to.lid, { arrival, ctx: dir === 'later' ? later : earlier });
      if (dir === 'later') { list = list.concat(res.journeys); later = res.later; }
      else {
        const shift = res.journeys.length;
        list = res.journeys.concat(list);
        earlier = res.earlier;
        const moved = [...opened].map((i) => i + shift);
        opened.clear();
        moved.forEach((i) => opened.add(i));
      }
      draw();
      setStatus(status, liveStatus(false));
    } catch (e) {
      setStatus(status, esc(e.message), true);
    }
  }

  out.innerHTML = skeleton(4);
  load();
  if (!when) setRefresh(load, 60);
}

// ---------- Ansicht: Favoriten / Start ----------
function greeting() {
  const h = parseInt(hourFmt.format(new Date()), 10);
  if (h < 5) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 18) return 'Hallo';
  return 'Guten Abend';
}

function miniJourneys(r, link) {
  const upcoming = (r.journeys || []).filter((j) => (j.from.dep?.realtime || j.from.dep?.planned) > Date.now() - 60000).slice(0, 3);
  if (!upcoming.length) return '<div class="note">Keine Verbindung gefunden.</div>';
  return upcoming.map((j) => `
    <a class="mini" href="${link}">
      <div><div class="tt">${fmtTime(j.from.dep?.planned)}<small>→ ${fmtTime(j.to.arr?.planned)}</small></div>
        <div class="tl-rt" style="margin-top:2px">${rtLine(j.from.dep)}</div>
        <div class="mini-dur">${durHtml(j.duration)}</div></div>
      <div class="chain">${chainHtml(j)}</div>
      ${countdownHtml(j.from.dep)}
    </a>`).join('');
}

function routeCardHtml(r, i) {
  const st = getRouteState(r);
  const eff = effectiveRoute(r, st);
  return `
    <div class="card fav" data-route="${i}">
      <div class="fav-head">
        <span class="ico">${ICON.route}</span>
        <a href="${routeHref(eff)}" class="route-title"><span>${esc(eff.from.name)}</span><span class="to">→ ${esc(eff.to.name)}</span></a>
        <button class="rm" data-rm-rt="${i}" title="Favorit entfernen" aria-label="Entfernen">✕</button>
      </div>
      <div class="fav-opts">
        <button class="opt" data-rev="${i}" aria-pressed="${st.rev}">⇄ ${st.rev ? 'Rückfahrt' : 'Hinfahrt'}</button>
        ${r.alt ? `
          <label class="switch">
            <input type="checkbox" data-alt="${i}" ${st.alt ? 'checked' : ''}>
            <span class="track"><span class="knob"></span></span>
            <span class="switch-label">${esc(altLabel(r))}</span>
          </label>` : ''}
      </div>
      <div data-rt="${i}">${skelRows(2)}</div>
    </div>`;
}

function renderHome() {
  document.title = 'Öffi Live';
  const favs = getFavs();
  const hasFavs = favs.stations.length || favs.routes.length;
  // Gruppe: Stationen oder Verbindungen (zuletzt gewählte wird gemerkt)
  const group = store.get('homeGroup', 'stations') === 'routes' ? 'routes' : 'stations';
  const showSt = group === 'stations';
  const groupEmpty = showSt ? !favs.stations.length : !favs.routes.length;

  main.innerHTML = `
    <div class="greet"><h1>${greeting()} 👋</h1><p>${esc(longDayFmt.format(new Date()))}</p></div>
    <div class="status" id="status"></div>
    ${hasFavs ? '' : `
      <div class="card pad">
        <p style="margin-top:0"><b>Noch keine Favoriten.</b></p>
        <p class="hint">Unter <b>Abfahrten</b> oder <b>Verbindung</b> suchen und mit ★ speichern – hier erscheinen sie dann mit Live-Zeiten.</p>
        ${PRESETS.stations.length || PRESETS.routes.length ? '<button class="btn block" id="presets">Standard-Favoriten laden</button>' : ''}
      </div>`}
    ${hasFavs ? `
      <div class="group-tabs" role="tablist" aria-label="Favoriten-Gruppe">
        <button role="tab" data-group="stations" aria-selected="${showSt}">
          ${ICON.board}<span>Stationen</span><span class="count">${favs.stations.length}</span>
        </button>
        <button role="tab" data-group="routes" aria-selected="${!showSt}">
          ${ICON.route}<span>Verbindungen</span><span class="count">${favs.routes.length}</span>
        </button>
      </div>
      <div class="group-body" role="tabpanel">
        ${groupEmpty ? `
          <div class="empty">
            <span class="big-ico">${showSt ? '🚏' : '🧭'}</span>
            Noch keine ${showSt ? 'Stationen' : 'Verbindungen'} gespeichert.<br>
            <a class="link-btn" href="${showSt ? '#/board' : '#/route'}">${showSt ? 'Station suchen' : 'Verbindung suchen'} und mit ★ merken</a>
          </div>`
          : showSt ? '<div id="fav-st"></div>'
            : `<div id="fav-rt">${favs.routes.map(routeCardHtml).join('')}</div>`}
      </div>` : ''}
    <div class="section-title">In der Nähe</div>
    <button class="btn ghost block" id="near">${ICON.pin} Haltestellen in meiner Nähe</button>
    <div class="card" id="near-wrap" hidden><ul class="near-list" id="near-list" style="margin:0"></ul></div>
    ${hasFavs ? `
      <div class="section-title">Teilen</div>
      <button class="btn ghost block" id="share">Favoriten-Link für Freunde erstellen</button>
      <p class="hint" id="share-out" style="text-align:center"></p>` : ''}
    ${hasFavs && presetsMissing() ? '<button class="link-btn" id="presets" style="width:100%">Standard-Favoriten wiederherstellen</button>' : ''}`;

  const stEl = $('#fav-st');
  if (stEl) {
    stEl.innerHTML = favs.stations.map((s, i) => `
      <div class="card fav">
        <div class="fav-head">
          <span class="ico">${ICON.board}</span>
          <a href="${href('/board', { lid: s.lid, name: s.name })}">${esc(s.name)}</a>
          <button class="rm" data-rm-st="${i}" title="Favorit entfernen" aria-label="Entfernen">✕</button>
        </div>
        <div data-st="${i}">${skelRows(3)}</div>
      </div>`).join('');
  }
  $$('[data-rm-st]').forEach((b) => b.addEventListener('click', () => {
    const f = getFavs(); f.stations.splice(+b.dataset.rmSt, 1); saveFavs(f); renderHome();
  }));
  $$('#presets').forEach((b) => b.addEventListener('click', () => { mergeFavs(PRESETS); renderHome(); }));
  $$('.group-tabs button').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.group === group) return;
    store.set('homeGroup', b.dataset.group);
    renderHome();
  }));

  const status = $('#status');

  async function loadRoutes(indices) {
    const routes = indices.map((i) => effectiveRoute(favs.routes[i]));
    const res = await api.journeysMulti(routes, { results: 3 });
    res.forEach((r, k) => {
      const i = indices[k];
      const el = $(`[data-rt="${i}"]`);
      if (!el) return;
      el.innerHTML = r.error ? `<div class="note">${esc(r.error.message)}</div>` : miniJourneys(r, routeHref(routes[k]));
    });
  }

  // Richtung / Alternative umschalten → nur diese Karte neu laden
  function updateRouteCard(i, change) {
    const r = favs.routes[i];
    const st = { ...getRouteState(r), ...change };
    setRouteState(r, st);
    const card = $(`[data-route="${i}"]`);
    card.outerHTML = routeCardHtml(r, i);
    bindRouteCard(i);
    loadRoutes([i]).catch((e) => setStatus(status, esc(e.message), true));
  }
  function bindRouteCard(i) {
    $(`[data-rev="${i}"]`)?.addEventListener('click', () => updateRouteCard(i, { rev: !getRouteState(favs.routes[i]).rev }));
    $(`[data-alt="${i}"]`)?.addEventListener('change', (e) => updateRouteCard(i, { alt: e.target.checked }));
    $(`[data-rm-rt="${i}"]`)?.addEventListener('click', () => {
      const f = getFavs(); f.routes.splice(i, 1); saveFavs(f); renderHome();
    });
  }
  if (!showSt) favs.routes.forEach((_, i) => bindRouteCard(i));

  // Nur die sichtbare Gruppe laden
  async function load() {
    const tasks = [];
    if (showSt && favs.stations.length) {
      tasks.push(api.departuresMulti(favs.stations.map((s) => s.lid), { max: 4 }).then((res) => {
        res.forEach((r, i) => {
          const el = $(`[data-st="${i}"]`);
          if (!el) return;
          el.innerHTML = r.error ? `<div class="note">${esc(r.error.message)}</div>`
            : r.items.length ? `<ul class="deps">${r.items.map(depRow).join('')}</ul>`
              : '<div class="note">Keine Abfahrten in den nächsten 90 Minuten.</div>';
        });
      }));
    }
    if (!showSt && favs.routes.length) tasks.push(loadRoutes(favs.routes.map((_, i) => i)));
    try {
      await Promise.all(tasks);
      if (tasks.length) setStatus(status, liveStatus(true));
    } catch (e) {
      setStatus(status, esc(e.message), true);
      // Lade-Platzhalter, die noch stehen, durch einen Hinweis ersetzen
      $$('[data-st], [data-rt]').forEach((el) => {
        if (el.querySelector('.skel')) el.innerHTML = '<div class="note">Daten derzeit nicht verfügbar.</div>';
      });
    }
  }
  if (hasFavs && !groupEmpty) {
    load();
    setRefresh(load);
  }

  $('#near').addEventListener('click', () => {
    const btn = $('#near');
    if (!navigator.geolocation) { setStatus(status, 'Standort wird von diesem Browser nicht unterstützt.', true); return; }
    btn.textContent = 'Standort wird ermittelt …';
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        const res = await api.nearbyStations(pos.coords.latitude, pos.coords.longitude);
        $('#near-list').innerHTML = res.length ? res.map((l) => `
          <li><a href="${href('/board', { lid: l.lid, name: l.name })}"><span>${esc(l.name)}</span><small>${l.distance ?? ''} m</small></a></li>`).join('')
          : '<li><a>Keine Haltestelle im Umkreis von 2 km.</a></li>';
        $('#near-wrap').hidden = false;
        btn.hidden = true;
      } catch (e) {
        setStatus(status, esc(e.message), true);
      }
    }, () => { btn.textContent = 'Standort nicht verfügbar – erneut versuchen'; }, { enableHighAccuracy: true, timeout: 15000 });
  });

  $('#share')?.addEventListener('click', async () => {
    const data = btoa(unescape(encodeURIComponent(JSON.stringify(getFavs()))));
    const url = location.origin + location.pathname + href('/import', { d: data });
    const outEl = $('#share-out');
    if (navigator.share) {
      try { await navigator.share({ title: 'Öffi Live Favoriten', url }); return; } catch { /* abgebrochen */ }
    }
    try {
      await navigator.clipboard.writeText(url);
      outEl.textContent = '✓ Link kopiert – einfach per WhatsApp & Co. schicken.';
    } catch {
      outEl.innerHTML = `<input class="time-input" style="width:100%" readonly value="${esc(url)}" onclick="this.select()">`;
    }
  });
}

// ---------- Ansicht: Favoriten übernehmen ----------
function renderImport(params) {
  let data = null;
  try {
    data = JSON.parse(decodeURIComponent(escape(atob(params.get('d') || ''))));
  } catch { /* ungültig */ }
  const stations = (data?.stations || []).filter((s) => s?.lid && s?.name);
  const routes = (data?.routes || []).filter((r) => r?.from?.lid && r?.to?.lid);
  if (!stations.length && !routes.length) {
    main.innerHTML = '<div class="empty"><span class="big-ico">🔗</span>Der Link enthält keine gültigen Favoriten.</div>';
    return;
  }
  main.innerHTML = `
    <div class="greet" style="margin-bottom:14px"><h1>Favoriten übernehmen</h1><p>Jemand hat dir Haltestellen und Strecken geschickt.</p></div>
    <div class="card">
      <ul class="near-list" style="margin:0">
        ${routes.map((r) => `<li><a><span>${esc(r.from.name)} → ${esc(r.to.name)}</span><small>Strecke</small></a></li>`).join('')}
        ${stations.map((s) => `<li><a><span>${esc(s.name)}</span><small>Haltestelle</small></a></li>`).join('')}
      </ul>
    </div>
    <p class="hint" style="text-align:center">Deine bestehenden Favoriten bleiben erhalten.</p>
    <button class="btn block" id="ok">Übernehmen</button>
    <a class="link-btn" href="#/" style="display:block;text-align:center">Abbrechen</a>`;
  $('#ok').addEventListener('click', () => {
    mergeFavs({ stations, routes });
    go('/');
  });
}

// ---------- Start ----------
render();

// Versionsnummer im Fußbereich (zum Prüfen, ob ein Update angekommen ist)
const foot = document.querySelector('.foot');
if (foot) foot.insertAdjacentHTML('beforeend', ` · Version ${APP_VERSION}`);

// Updates: beim Öffnen und beim Zurückkehren in die App nach neuer Version suchen.
// Ist eine neue Version aktiv, lädt die App sich einmal automatisch neu.
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    setInterval(check, 30 * 60 * 1000);
  }).catch(() => {});
}
