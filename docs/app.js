import * as api from './hafas.js';
import { REFRESH_SECONDS } from './config.js';
import { PRESETS } from './presets.js';

// Versionsnummer "Haupt.Neben" – bei jeder Änderung erhöhen (gleiche Nummer wie CACHE in sw.js):
//  kleine Änderung (Text, Optik, Fehlerbehebung)  → Nebenversion: 24.1 → 24.2
//  große Änderung (neue Funktion, Umbau)           → neue Hauptversion: 24.x → 25
const APP_VERSION = '24.1';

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
const saveFavs = (f) => { store.set('favs', f); schedulePush(); };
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
  schedulePush();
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
// ---------- Konto-Synchronisierung (nur auf eigener Domain, Anmeldung über Cloudflare Access) ----------
const SYNC_AVAILABLE = !location.hostname.endsWith('.github.io');
const syncInfo = () => store.get('sync', null); // { email, last, error }
let pushTimer = null;

async function syncFetch(method, body) {
  const res = await fetch('/me/favs', {
    method,
    redirect: 'manual', // nicht angemeldet → Access leitet um → hier als "abgemeldet" erkennen
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body,
  });
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
    const e = new Error('Anmeldung abgelaufen – bitte erneut anmelden.');
    e.code = 'AUTH';
    throw e;
  }
  if (res.status === 503) throw new Error('Synchronisierung ist am Server noch nicht eingerichtet.');
  if (!res.ok) throw new Error(`Synchronisierung fehlgeschlagen (${res.status}).`);
  return res.json();
}
const syncPayload = () => JSON.stringify({ favs: getFavs(), routeState: store.get('routeState', {}) });
function setSyncState(change) {
  const s = syncInfo();
  if (s) store.set('sync', { ...s, ...change });
}
async function pushSync() {
  try {
    await syncFetch('PUT', syncPayload());
    setSyncState({ last: Date.now(), error: null });
  } catch (e) {
    setSyncState({ error: e.code === 'AUTH' ? 'auth' : 'net' });
  }
}
// Änderungen kurz sammeln und dann hochladen
function schedulePush() {
  if (!SYNC_AVAILABLE || !syncInfo()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushSync, 800);
}
// Vom Server laden: Server-Stand gilt; ist dort noch nichts, wird der lokale Stand hochgeladen
// merge = true beim Anmelden auf einem Gerät: Favoriten von Konto und Gerät zusammenführen,
// damit nichts verloren geht. Danach (merge = false) gilt der Stand im Konto.
async function pullSync({ merge = false } = {}) {
  const r = await syncFetch('GET');
  const server = r.data?.favs;
  if (server && !merge) {
    store.set('favs', server);
    if (r.data.routeState) store.set('routeState', r.data.routeState);
  } else {
    if (server) {
      const local = getFavs();
      const f = { stations: [...server.stations], routes: [...server.routes] };
      local.stations.forEach((s) => { if (!f.stations.some((x) => x.lid === s.lid)) f.stations.push(s); });
      local.routes.forEach((rt) => { if (routeIndex(f, rt.from, rt.to) < 0) f.routes.push(rt); });
      store.set('favs', f);
      store.set('routeState', { ...(r.data.routeState || {}), ...store.get('routeState', {}) });
    }
    await syncFetch('PUT', syncPayload());
  }
  store.set('sync', { email: r.email, last: Date.now(), error: null });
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
  else if (path === '/info') renderInfo();
  else if (path === '/sync') renderSyncStart();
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
  const tripAttrs = d.id && d.stopIdx != null
    ? ` data-jid="${esc(d.id)}" data-idx="${d.stopIdx}" data-type="${esc(d.line.type)}" tabindex="0" role="button" aria-expanded="false"` : '';
  return `
  <li class="dep ${d.cancelled ? 'is-cncl' : ''}"${tripAttrs}>
    ${lineBadge(d.line)}
    <div class="dep-main">
      <div class="dep-dir">${esc(d.direction || '')}</div>
      <div class="dep-sub">${parts.join('<span class="sep">·</span>')}</div>
      ${messagesHtml(d.messages, 2)}
    </div>
    ${countdownHtml(d)}
  </li>`;
}

// ---------- Fahrtverlauf: Antippen einer Abfahrt zeigt die nächsten Halte mit Live-Zeiten ----------
const openTrips = new Set(); // geöffnete Fahrten (bleiben bei automatischer Aktualisierung offen)
const tripKey = (li) => `${li.dataset.jid}|${li.dataset.idx}`;
const TRIP_SHOW = 5;

function tripStopHtml(s) {
  const ev = s.arr || s.dep;
  return `
    <li class="${ev?.cancelled ? 'is-cncl' : ''}">
      <span class="tm"><b>${fmtTime(ev?.planned)}</b>${delayChip(ev)}</span>
      <span class="nm">${esc(s.stop?.name || '')}</span>
    </li>`;
}

async function loadTrip(li) {
  let panel = li.nextElementSibling;
  if (!panel || !panel.classList.contains('trip')) {
    li.insertAdjacentHTML('afterend', `<li class="trip t-${esc(li.dataset.type)}"><div class="trip-load">${skelRows(2)}</div></li>`);
    panel = li.nextElementSibling;
  }
  li.setAttribute('aria-expanded', 'true');
  li.classList.add('trip-open');
  try {
    const stops = await api.journeyStops(li.dataset.jid);
    if (!openTrips.has(tripKey(li)) || !li.isConnected) return;
    const next = stops.filter((s) => s.idx > +li.dataset.idx);
    if (!next.length) { panel.innerHTML = '<div class="note">Endhaltestelle – keine weiteren Halte.</div>'; return; }
    const first = next.slice(0, TRIP_SHOW);
    const rest = next.slice(TRIP_SHOW);
    panel.innerHTML = `
      <div class="trip-title">Nächste Halte</div>
      <ol class="trip-stops">${first.map(tripStopHtml).join('')}</ol>
      ${rest.length ? `
        <ol class="trip-stops trip-rest" hidden>${rest.map(tripStopHtml).join('')}</ol>
        <button class="trip-more">+ ${rest.length} weitere Halt${rest.length > 1 ? 'e' : ''} bis ${esc(next[next.length - 1].stop?.name || '')}</button>` : ''}`;
    $('.trip-more', panel)?.addEventListener('click', (e) => {
      e.stopPropagation();
      $('.trip-rest', panel).hidden = false;
      e.currentTarget.remove();
    });
  } catch (e) {
    if (panel.isConnected) panel.innerHTML = `<div class="note">${esc(e.message)}</div>`;
  }
}

function toggleTrip(li) {
  const key = tripKey(li);
  if (openTrips.has(key)) {
    openTrips.delete(key);
    li.setAttribute('aria-expanded', 'false');
    li.classList.remove('trip-open');
    const panel = li.nextElementSibling;
    if (panel?.classList.contains('trip')) panel.remove();
  } else {
    openTrips.add(key);
    loadTrip(li);
  }
}

// Nach dem (Neu-)Zeichnen einer Tafel: zuvor geöffnete Fahrten wieder öffnen (mit frischen Live-Zeiten)
function restoreTrips(container) {
  $$('.dep[data-jid]', container).forEach((li) => { if (openTrips.has(tripKey(li))) loadTrip(li); });
}

document.addEventListener('click', (e) => {
  const li = e.target.closest('.dep[data-jid]');
  if (!li || e.target.closest('details, a, button')) return;
  toggleTrip(li);
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.dep[data-jid]')) { e.preventDefault(); toggleTrip(e.target); }
});

const skelRows = (n) => Array.from({ length: n }, () => `
  <div class="skel"><i class="b"></i><div class="two"><i></i><i></i></div><i class="b"></i></div>`).join('');
const skeleton = (n = 5) => `<div class="card">${skelRows(n)}</div>`;

function setStatus(el, html, isError = false) {
  el.classList.toggle('error', isError);
  el.innerHTML = html;
}
// Rechts: Versionsnummer über dem Zeitstempel (zum Prüfen, ob ein Update angekommen ist)
const liveStatus = (auto) => `<span class="live ${auto ? '' : 'paused'}">${auto ? 'LIVE' : 'FAHRPLAN'}</span>
  <span class="status-right"><span class="ver">Version ${APP_VERSION}</span><span>Stand ${secFmt.format(new Date())}</span></span>`;
const fromLocalInput = (v) => (v ? new Date(v) : new Date());

// ---------- Standort (2 Minuten gemerkt, damit nicht ständig neu gefragt wird) ----------
let lastPos = null;
function currentPosition() {
  if (lastPos && Date.now() - lastPos.t < 120000) return Promise.resolve(lastPos);
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('Standort wird von diesem Browser nicht unterstützt.')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { lastPos = { lat: p.coords.latitude, lon: p.coords.longitude, t: Date.now() }; resolve(lastPos); },
      () => reject(new Error('Standort nicht verfügbar oder nicht freigegeben.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}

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
    // Ganz oben: Haltestellen in der Nähe (per Standort)
    if ('geolocation' in navigator) {
      list.insertAdjacentHTML('afterbegin', `<li class="ac-near" data-near="1">${ICON.pin}<span>Haltestellen in meiner Nähe</span></li>`);
      list.hidden = false;
    }
  }
  // Standort ermitteln und nächste Haltestellen in der Liste anzeigen
  let locating = false;
  async function showNearby() {
    locating = true;
    showMessage('📍 Standort wird ermittelt …');
    try {
      const pos = await currentPosition();
      const res = await api.nearbyStations(pos.lat, pos.lon);
      if (res.length) show(res, 'In der Nähe'); else showMessage('Keine Haltestelle im Umkreis von 2 km.');
    } catch (e) {
      showMessage(e.message || 'Standort nicht verfügbar oder nicht freigegeben.');
    } finally {
      locating = false;
      list.hidden = false;
    }
  }
  // Klick außerhalb schließt die Liste (falls das Feld durch die Standortabfrage den Fokus verloren hat)
  document.addEventListener('pointerdown', (e) => {
    if (!container.isConnected) return;
    if (!container.contains(e.target) && document.activeElement !== input) list.hidden = true;
  });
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
    // Auch bei ausgefülltem Feld Vorschläge zeigen; Text markieren, damit Tippen ihn ersetzt
    suggestions();
    if (input.value) input.select();
  });
  input.addEventListener('blur', () => setTimeout(() => { if (!locating) list.hidden = true; }, 150));
  list.addEventListener('mousedown', (e) => {
    if (e.target.closest('[data-near]')) { e.preventDefault(); showNearby(); return; }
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
      restoreTrips(out);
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

// Verbindungen: auf-/zuklappbar wie Stationen, standardmäßig zu; geöffnete werden gemerkt
const isRouteOpen = (r) => store.get('openRoutes', []).includes(routeKey(r));
function setRouteOpen(r, open) {
  const list = store.get('openRoutes', []).filter((k) => k !== routeKey(r));
  if (open) list.push(routeKey(r));
  store.set('openRoutes', list);
}

function routeCardHtml(r, i) {
  const st = getRouteState(r);
  const eff = effectiveRoute(r, st);
  const open = isRouteOpen(r);
  return `
    <div class="card fav st-fav ${open ? 'open' : ''}" data-route="${i}">
      <div class="fav-head">
        <button class="st-toggle" data-toggle-rt="${i}" aria-expanded="${open}">
          <span class="ico">${ICON.route}</span>
          <span class="route-title st-name"><span>${esc(eff.from.name)}</span><span class="to">→ ${esc(eff.to.name)}</span></span>
          <span class="st-chev" aria-hidden="true">⌄</span>
        </button>
        <button class="rm" data-rm-rt="${i}" title="Favorit entfernen" aria-label="Entfernen">✕</button>
      </div>
      <div class="st-body" ${open ? '' : 'hidden'}>
      <div class="fav-opts">
        <button class="opt" data-rev="${i}" aria-pressed="${st.rev}">⇄ ${st.rev ? 'Rückfahrt' : 'Hinfahrt'}</button>
        ${r.alt ? `
          <label class="switch">
            <input type="checkbox" data-alt="${i}" ${st.alt ? 'checked' : ''}>
            <span class="track"><span class="knob"></span></span>
            <span class="switch-label">${esc(altLabel(r))}</span>
          </label>` : ''}
      </div>
      <div data-rt="${i}">${open ? skelRows(2) : ''}</div>
      <a class="st-more" href="${routeHref(eff)}">Alle Verbindungen öffnen ›</a>
      </div>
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
    ${syncSectionHtml()}
    ${hasFavs ? `
      <div class="section-title">Teilen</div>
      <button class="btn ghost block" id="share">Favoriten-Link für Freunde erstellen</button>
      <p class="hint" id="share-out" style="text-align:center"></p>` : ''}
    ${hasFavs && presetsMissing() ? '<button class="link-btn" id="presets" style="width:100%">Standard-Favoriten wiederherstellen</button>' : ''}`;

  // Stationen: auf-/zuklappbar, standardmäßig zu; geöffnete werden gemerkt
  const openSt = new Set(store.get('openStations', []));
  const stEl = $('#fav-st');
  if (stEl) {
    stEl.innerHTML = favs.stations.map((s, i) => {
      const open = openSt.has(s.lid);
      return `
      <div class="card fav st-fav ${open ? 'open' : ''}" data-stcard="${i}">
        <div class="fav-head">
          <button class="st-toggle" data-toggle-st="${i}" aria-expanded="${open}">
            <span class="ico">${ICON.board}</span>
            <span class="st-name">${esc(s.name)}</span>
            <span class="st-chev" aria-hidden="true">⌄</span>
          </button>
          <button class="rm" data-rm-st="${i}" title="Favorit entfernen" aria-label="Entfernen">✕</button>
        </div>
        <div class="st-body" ${open ? '' : 'hidden'}>
          <div data-st="${i}">${open ? skelRows(3) : ''}</div>
          <a class="st-more" href="${href('/board', { lid: s.lid, name: s.name })}">Ganze Abfahrtstafel öffnen ›</a>
        </div>
      </div>`;
    }).join('');
  }
  $$('[data-toggle-st]').forEach((b) => b.addEventListener('click', () => {
    const i = +b.dataset.toggleSt;
    const s = favs.stations[i];
    const card = $(`[data-stcard="${i}"]`);
    const body = $('.st-body', card);
    const nowOpen = !openSt.has(s.lid);
    if (nowOpen) openSt.add(s.lid); else openSt.delete(s.lid);
    store.set('openStations', [...openSt]);
    card.classList.toggle('open', nowOpen);
    b.setAttribute('aria-expanded', String(nowOpen));
    body.hidden = !nowOpen;
    if (nowOpen) {
      $(`[data-st="${i}"]`).innerHTML = skelRows(3);
      loadStations([i]).catch((e) => setStatus(status, esc(e.message), true));
    }
  }));
  $$('[data-rm-st]').forEach((b) => b.addEventListener('click', () => {
    const f = getFavs(); f.stations.splice(+b.dataset.rmSt, 1); saveFavs(f); renderHome();
  }));
  $$('#presets').forEach((b) => b.addEventListener('click', () => { mergeFavs(PRESETS); renderHome(); }));
  $('#sync-login')?.addEventListener('click', () => { location.href = '/me/login'; });
  $('#sync-logout')?.addEventListener('click', () => {
    if (!confirm('Synchronisierung auf diesem Gerät beenden? Die Favoriten bleiben hier gespeichert.')) return;
    store.set('sync', null);
    renderHome();
  });
  $('#sync-now')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { await pullSync(); } catch (err) { setSyncState({ error: err.code === 'AUTH' ? 'auth' : 'net' }); }
    renderHome();
  });
  $$('.group-tabs button').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.group === group) return;
    store.set('homeGroup', b.dataset.group);
    renderHome();
  }));

  const status = $('#status');

  async function loadRoutes(indices) {
    if (!indices.length) return;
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
    if (isRouteOpen(r)) loadRoutes([i]).catch((e) => setStatus(status, esc(e.message), true));
  }
  function bindRouteCard(i) {
    $(`[data-toggle-rt="${i}"]`)?.addEventListener('click', (e) => {
      const r = favs.routes[i];
      const card = $(`[data-route="${i}"]`);
      const nowOpen = !isRouteOpen(r);
      setRouteOpen(r, nowOpen);
      card.classList.toggle('open', nowOpen);
      e.currentTarget.setAttribute('aria-expanded', String(nowOpen));
      $('.st-body', card).hidden = !nowOpen;
      if (nowOpen) {
        $(`[data-rt="${i}"]`).innerHTML = skelRows(2);
        loadRoutes([i]).catch((err) => setStatus(status, esc(err.message), true));
      }
    });
    $(`[data-rev="${i}"]`)?.addEventListener('click', () => updateRouteCard(i, { rev: !getRouteState(favs.routes[i]).rev }));
    $(`[data-alt="${i}"]`)?.addEventListener('change', (e) => updateRouteCard(i, { alt: e.target.checked }));
    $(`[data-rm-rt="${i}"]`)?.addEventListener('click', () => {
      const f = getFavs(); f.routes.splice(i, 1); saveFavs(f); renderHome();
    });
  }
  if (!showSt) favs.routes.forEach((_, i) => bindRouteCard(i));

  // Nächste 8 Abfahrten für die angegebenen (aufgeklappten) Stationen laden
  async function loadStations(indices) {
    if (!indices.length) return;
    const res = await api.departuresMulti(indices.map((i) => favs.stations[i].lid), { max: 8, duration: 180 });
    res.forEach((r, k) => {
      const el = $(`[data-st="${indices[k]}"]`);
      if (!el) return;
      el.innerHTML = r.error ? `<div class="note">${esc(r.error.message)}</div>`
        : r.items.length ? `<ul class="deps">${r.items.map(depRow).join('')}</ul>`
          : '<div class="note">Keine Abfahrten in den nächsten 3 Stunden.</div>';
      restoreTrips(el);
    });
    setStatus(status, liveStatus(true));
  }

  // Nur die sichtbare Gruppe laden (bei Stationen nur die aufgeklappten)
  async function load() {
    const tasks = [];
    if (showSt && favs.stations.length) {
      const openIdx = favs.stations.map((s, i) => (openSt.has(s.lid) ? i : -1)).filter((i) => i >= 0);
      if (openIdx.length) tasks.push(loadStations(openIdx));
    }
    if (!showSt && favs.routes.length) {
      const openIdx = favs.routes.map((r, i) => (isRouteOpen(r) ? i : -1)).filter((i) => i >= 0);
      if (openIdx.length) tasks.push(loadRoutes(openIdx));
    }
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

// ---------- Konto: Anzeige auf der Startseite + Rückkehr nach der Anmeldung ----------
function syncSectionHtml() {
  if (!SYNC_AVAILABLE) return '';
  const s = syncInfo();
  if (!s) {
    return `
      <div class="section-title">Konto</div>
      <button class="btn ghost block" id="sync-login">☁️ Mit meinem Konto synchronisieren</button>
      <p class="hint" style="text-align:center">Favoriten auf allen Geräten – nur für freigeschaltete Konten.</p>`;
  }
  const state = s.error === 'auth'
    ? '<span style="color:var(--bad)">Anmeldung abgelaufen</span> · <a class="link-inline" href="/me/login">erneut anmelden</a>'
    : s.error === 'net'
      ? '<span style="color:var(--warn)">Zuletzt nicht erreichbar – wird beim nächsten Speichern erneut versucht</span>'
      : `Zuletzt synchronisiert ${s.last ? `${dayFmt.format(new Date(s.last))} ${fmtTime(new Date(s.last))}` : '–'}`;
  return `
    <div class="section-title">Konto</div>
    <div class="card pad sync-card">
      <div class="sync-who">☁️ Angemeldet als <b>${esc(s.email)}</b></div>
      <div class="hint">${state}</div>
      <div class="row" style="margin-top:8px">
        <button class="btn ghost" id="sync-now">Jetzt synchronisieren</button>
        <button class="link-btn" id="sync-logout">Abmelden</button>
      </div>
    </div>`;
}

async function renderSyncStart() {
  document.title = 'Anmeldung · Öffi Live';
  main.innerHTML = '<div class="empty"><span class="big-ico">☁️</span>Favoriten werden synchronisiert …</div>';
  try {
    await pullSync({ merge: true });
    go('/');
  } catch (e) {
    main.innerHTML = `<div class="empty"><span class="big-ico">⚠️</span>${esc(e.message)}<br><a class="link-btn" href="#/">Zurück</a></div>`;
  }
}

// ---------- Ansicht: Info & Impressum ----------
function renderInfo() {
  document.title = 'Info & Impressum · Öffi Live';
  main.innerHTML = `
    <div class="greet" style="margin-bottom:16px"><h1>Info & Impressum</h1><p>Öffi Live · Version ${APP_VERSION}</p></div>

    <section class="card pad info">
      <h2>Was ist Öffi Live?</h2>
      <p>Eine schlanke Web-App für <b>Echtzeit-Abfahrten und Verbindungen</b> von Bahn, Bus und Straßenbahn in Österreich –
      mit Verspätungen, Ausfällen, Gleiswechseln und Favoriten. Sie läuft im Browser und lässt sich am Handy wie eine App installieren.</p>
    </section>

    <section class="card pad info">
      <h2>So funktioniert's</h2>
      <div class="arch">
        <div class="arch-box"><b>📱 Handy / Browser</b><span>App läuft lokal (PWA)</span></div>
        <div class="arch-arrow">⇅</div>
        <div class="arch-box"><b>Cloudflare Worker · oeffi.schutting.win</b><span>liefert die App aus, leitet Fahrplan-Abfragen weiter, speichert Favoriten</span></div>
        <div class="arch-arrow">⇅</div>
        <div class="arch-row">
          <div class="arch-box"><b>GitHub</b><span>Quellcode + App-Dateien (Pages)</span></div>
          <div class="arch-box"><b>🚆 ÖBB-Fahrplanauskunft</b><span>Echtzeitdaten (HAFAS)</span></div>
        </div>
        <div class="arch-arrow">+</div>
        <div class="arch-row">
          <div class="arch-box"><b>Cloudflare Access</b><span>Anmeldung (nur /me)</span></div>
          <div class="arch-box"><b>Cloudflare KV</b><span>gespeicherte Favoriten</span></div>
        </div>
      </div>
      <ul class="info-list">
        <li><b>Frontend:</b> Progressive Web App aus HTML, CSS und JavaScript ohne Frameworks (ca. 1.600 Zeilen JavaScript und 600 Zeilen CSS, dazu ca. 280 Zeilen Worker-Code).
        Installierbar, Vollbild, Hell-/Dunkelmodus, Favoriten im Browser-Speicher (localStorage).</li>
        <li><b>Hosting:</b> Die App-Dateien liegen auf GitHub (GitHub Pages). Unter der eigenen Domain reicht der Cloudflare Worker sie
        unverändert durch – so gibt es nur eine Quelle, und ein <code>git push</code> aktualisiert beide Adressen.</li>
        <li><b>Proxy (Cloudflare Worker):</b> Browser dürfen fremde Schnittstellen aus Sicherheitsgründen nicht direkt abfragen (CORS).
        Der Worker nimmt Abfragen der App entgegen, lässt nur lesende Fahrplan-Methoden zu (Stationssuche, Abfahrten, Verbindungen,
        Fahrtverlauf) und leitet sie an die ÖBB weiter. Fremde Webseiten werden abgewiesen.</li>
        <li><b>Daten:</b> ÖBB-Fahrplanauskunft über die HAFAS-Schnittstelle (dieselbe wie in der ÖBB-App „Scotty“) – österreichweit inkl.
        Regionalbus und Straßenbahn, mit Echtzeit. Die Antworten werden in der App in einfache Objekte umgerechnet (Zeiten, Verspätungen, Gleise, Meldungen).</li>
        <li><b>Konto-Synchronisierung:</b> Der Pfad <code>/me</code> ist durch Cloudflare Access geschützt (Anmeldung nur für freigeschaltete E-Mail-Adressen).
        Access schickt ein signiertes Token (JWT) mit; der Worker prüft die Signatur selbst mit den öffentlichen Schlüsseln von Cloudflare
        und speichert die Favoriten im Schlüssel-Wert-Speicher Cloudflare KV. Beim ersten Anmelden werden Gerät und Konto zusammengeführt.</li>
        <li><b>Updates:</b> Ein Service Worker hält die App offline bereit und prüft bei jedem Öffnen auf eine neue Version (Versionsnummer unten, Schema „Haupt.Neben“: kleine Änderungen
        erhöhen die Nebenversion, z. B. 24.1 → 24.2; große Neuerungen die Hauptversion, z. B. 25).
        Ist eine da, lädt sich die App einmal selbst neu.</li>
        <li><b>Veröffentlichen:</b> App-Änderungen per <code>git push</code> zu GitHub (nach ca. 30 Sekunden online).
        Worker-Änderungen mit Wrangler, dem Kommandozeilen-Tool von Cloudflare: im Ordner <code>worker</code> den Befehl
        <code>npm run deploy</code> ausführen. Öffi Live hat dafür ein <b>eigenes Wrangler</b> (festgelegt in <code>package.json</code>) –
        unabhängig von anderen Projekten auf demselben PC.</li>
        <li><b>Kosten:</b> 0 € für Betrieb – GitHub Pages, Cloudflare Workers, Access und KV im Gratis-Tarif; nur die Domain kostet.</li>
      </ul>
    </section>

    <section class="card pad info">
      <h2>Was wir dabei gelernt haben</h2>
      <ul class="info-list">
        <li><b>CORS:</b> Eine Webseite darf nicht einfach Daten von einer fremden Adresse lesen – deshalb braucht es einen eigenen Server (Proxy) dazwischen.</li>
        <li><b>Zwischenspeicher (Caching) gibt es auf mehreren Ebenen:</b> Browser, Service Worker und Cloudflare. Ein Update kam zuerst nicht an,
        weil Cloudflare die Dateien 4 Stunden aufbewahrt hat. Lösung: bewusst steuern, was wie lange zwischengespeichert wird.</li>
        <li><b>Zeichensätze:</b> Ein falsch eingelesenes UTF-8 macht aus „ü“ ein „Ã¼“ und zerstört Emojis. Werkzeuge müssen dieselbe Kodierung verwenden.</li>
        <li><b>Anmeldung sicher prüfen:</b> Einem mitgeschickten Namen oder Header darf man nicht trauen – nur einem kryptografisch signierten Token, dessen Signatur geprüft wird.</li>
        <li><b>Daten pro Adresse:</b> Browser-Speicher ist an die Adresse gebunden. Nach dem Umzug auf die eigene Domain waren die Favoriten deshalb „weg“ – daraus entstand die Konto-Synchronisierung.</li>
        <li><b>Projekte sauber trennen:</b> Anfangs wurde das Veröffentlichungs-Werkzeug eines anderen Projekts mitbenutzt. Funktioniert – aber eine
        Änderung dort hätte Öffi Live unbemerkt kaputt machen können. Darum bekommt jedes Projekt seine eigenen Werkzeuge in einer eigenen <code>package.json</code>.</li>
        <li><b>Inoffizielle Schnittstellen</b> funktionieren, können sich aber jederzeit ändern – für ein echtes Produkt bräuchte man einen offiziellen Datenzugang.</li>
      </ul>
    </section>

    <section class="card pad info">
      <h2>Entstehung</h2>
      <p>Konzept, Anforderungen und Tests: Markus Schutting. Programmiert mit Unterstützung der KI Claude (Anthropic) über Claude Code –
      Schritt für Schritt im Dialog, von der ersten Idee bis zur eigenen Domain mit Anmeldung.</p>
    </section>

    <section class="card pad info">
      <h2>Favoriten-Link für Freunde</h2>
      <p>Auf der Favoriten-Seite gibt es unten den Knopf <b>„Favoriten-Link für Freunde erstellen“</b>. Damit lassen sich die eigenen
      Stationen und Verbindungen an andere weitergeben, ohne dass sie alles selbst suchen müssen.</p>
      <ul class="info-list">
        <li><b>So funktioniert's:</b> Die App packt die Favoriten (Namen und Kennungen der Haltestellen, inkl. Rückfahrt-/Startpunkt-Einstellungen)
        in einen langen Link. Am Handy öffnet sich direkt das Teilen-Menü (z. B. WhatsApp), am PC wird der Link in die Zwischenablage kopiert.</li>
        <li><b>Beim Empfänger:</b> Der Link öffnet die Seite „Favoriten übernehmen“ mit einer Liste. Erst nach Tippen auf <b>„Übernehmen“</b>
        werden die Favoriten hinzugefügt – vorhandene Favoriten bleiben erhalten, doppelte werden übersprungen.</li>
        <li><b>Kein Server beteiligt:</b> Die Favoriten stecken vollständig im Link selbst (Base64-kodiert, also nur umgewandelt, <b>nicht verschlüsselt</b>).
        Es wird nichts hochgeladen oder gespeichert – wer den Link hat, kann die Haltestellen darin lesen.</li>
        <li><b>Kein Abo:</b> Der Link ist eine einmalige Kopie. Spätere Änderungen an den eigenen Favoriten kommen beim Empfänger nicht an –
        dafür einfach einen neuen Link erstellen.</li>
        <li><b>Nur für dieselbe Adresse:</b> Ein Link von oeffi.schutting.win übernimmt die Favoriten auch dort. Zum Sichern der eigenen Favoriten
        über mehrere Geräte gibt es zusätzlich die Konto-Synchronisierung (nur freigeschaltete Konten).</li>
      </ul>
    </section>

    <section class="card pad info">
      <h2>Datenschutz</h2>
      <ul class="info-list">
        <li>Kein Tracking, keine Werbung. Ohne Anmeldung keine Cookies; nur bei der Konto-Anmeldung setzt Cloudflare Access ein Anmelde-Cookie.</li>
        <li>Favoriten und Einstellungen werden <b>nur auf dem eigenen Gerät</b> gespeichert. Ausnahme: Wer sich für die
        Konto-Synchronisierung anmeldet (nur freigeschaltete Konten), dessen Favoriten werden zusätzlich bei Cloudflare gespeichert,
        verknüpft mit der E-Mail-Adresse.</li>
        <li>Fahrplan-Abfragen (Haltestellen, Zeiten) laufen über den Cloudflare Worker an die ÖBB. Der Standort wird nur verwendet, wenn „Haltestellen in meiner Nähe“ angetippt wird, und nur für diese Suche übermittelt.</li>
        <li>Die Schriftart wird von Google Fonts geladen; dabei wird die IP-Adresse an Google übertragen.</li>
      </ul>
    </section>

    <section class="card pad info">
      <h2>Haftungsausschluss</h2>
      <p>Alle Angaben ohne Gewähr. Öffi Live ist ein <b>privates, nicht-kommerzielles Projekt</b> und steht in keiner Verbindung zur ÖBB
      oder zu Verkehrsverbünden. Die Daten stammen aus einer öffentlich zugänglichen, aber nicht offiziell für Drittanbieter freigegebenen Schnittstelle
      und können jederzeit ausfallen. Für wichtige Fahrten bitte zusätzlich die offiziellen Kanäle der Verkehrsunternehmen nutzen.</p>
    </section>

    <section class="card pad info">
      <h2>Impressum</h2>
      <p>Privates, nicht-kommerzielles Projekt ohne Gewinnabsicht.<br>
      Betreiber: Markus Schutting, Klagenfurt</p>
      <p class="hint">Quellcode: <a class="link-inline" href="https://github.com/mschutting78/oeffi-live" target="_blank" rel="noopener">github.com/mschutting78/oeffi-live</a></p>
    </section>`;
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

// Versionsnummer immer sichtbar (ganz unten neben "Info & Impressum")
document.querySelector('.foot-link')?.insertAdjacentHTML('afterend', `<span class="foot-ver">Version ${APP_VERSION}</span>`);

// Beim Start: angemeldet? Dann aktuellen Stand vom Konto holen und Startseite neu zeichnen.
if (SYNC_AVAILABLE && syncInfo() && parseHash().path !== '/sync') {
  pullSync()
    .catch((e) => setSyncState({ error: e.code === 'AUTH' ? 'auth' : 'net' }))
    .finally(() => { if ((parseHash().path || '/') === '/') render(); });
}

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
