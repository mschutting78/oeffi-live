import * as api from './hafas.js';
import { REFRESH_SECONDS } from './config.js';
import { PRESETS } from './presets.js';

// Versionsnummer "Haupt.Neben" – bei jeder Änderung erhöhen (gleiche Nummer wie CACHE in sw.js):
//  kleine Änderung (Text, Optik, Fehlerbehebung)  → Nebenversion: 24.1 → 24.2
//  große Änderung (neue Funktion, Umbau)           → neue Hauptversion: 24.x → 25
const APP_VERSION = '29.3';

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
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/></svg>',
  image: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M20 16l-5-5-8 8"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 006.4 0l3-3a4.5 4.5 0 00-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 00-6.4 0l-3 3a4.5 4.5 0 006.4 6.4l1-1"/></svg>',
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
  stopRide();
  const { path, params } = parseHash();
  const shared = path.startsWith('/v/') ? decodeShortCode(path.slice(3)) : null; // geteilte Verbindung (Kurzlink)
  const tab = path === '/board' ? 'board' : path === '/route' || shared ? 'route'
    : path === '/find' || path === '/ride' || path.startsWith('/f/') ? 'train' : 'home';
  $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  // „Im Zug“: bei laufender Fahrt direkt zur Zug-Anzeige, sonst zur Zug-Suche
  const trainTab = $('.tabbar a[data-tab="train"]');
  if (trainTab) trainTab.setAttribute('href', activeRide() ? '#/ride' : '#/find');
  window.scrollTo(0, 0);
  main.style.animation = 'none';
  void main.offsetWidth; // Einblend-Animation neu starten
  main.style.animation = '';
  if (path === '/board') renderBoard(params);
  else if (path === '/route') renderRoute(params);
  else if (shared) renderRoute(new URLSearchParams(shared));
  else if (path === '/import') renderImport(params);
  else if (path === '/info') renderInfo();
  else if (path === '/sync') renderSyncStart();
  else if (path === '/ride') renderRide();
  else if (path === '/find') renderFind();
  else if (path.startsWith('/f/')) renderRideLink(path.slice(3));
  else renderHome();
}
window.addEventListener('hashchange', render);

// Höhe der Kopfzeile messen (für die angedockte Favoriten-Leiste) und „angedockt“ erkennen
const appbarEl = $('.appbar');
let appbarH = 64;
const measureAppbar = () => {
  appbarH = appbarEl?.offsetHeight || 64;
  document.documentElement.style.setProperty('--appbar-h', `${appbarH}px`);
};
measureAppbar();
if (appbarEl && 'ResizeObserver' in window) new ResizeObserver(measureAppbar).observe(appbarEl);
const markStuck = () => {
  const bar = $('.group-bar');
  if (bar) bar.classList.toggle('stuck', bar.getBoundingClientRect().top <= appbarH + 0.5);
};
window.addEventListener('scroll', markStuck, { passive: true });
window.addEventListener('hashchange', () => requestAnimationFrame(markStuck));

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
    ? ` data-jid="${esc(d.id)}" data-idx="${d.stopIdx}" data-type="${esc(d.line.type)}"${hasFormation(d.line) ? ` data-nr="${esc(d.line.num)}"` : ''} tabindex="0" role="button" aria-expanded="false"` : '';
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

// ---------- Wagenreihung & Auslastung (Daten der ÖBB-Live-App) ----------
const WR_SCALE = 3; // Pixel je Meter
const WR_LOAD = { 1: ['low', 'Geringe Auslastung'], 2: ['high', 'Hohe Auslastung'], 3: ['full', 'Volle Auslastung'] };
const WR_ICON = {
  bike: '🚲', wheelchair: '♿', restaurant: '🍴', snack: '☕', family: '👪', quiet: '🤫', info: 'ℹ️',
  lowfloor: '⤓', couchette: '🛏', sleeper: '🛌',
};
// Zug mit Wagen nur für Züge (nicht Bus/Straßenbahn/U-Bahn) und wenn die Zugnummer bekannt ist
const hasFormation = (line) => !!line?.num && ['longdistance', 'regional', 'sbahn'].includes(line.type);

function formationHtml(f) {
  if (!f) return '<div class="wr-none">Für diesen Zug gibt es keine Wagenreihung.</div>';
  const W = f.wagons;
  const trainLen = W.reduce((s, w) => s + w.length, 0);
  const pi = f.platformInfo;
  // Wo steht der Zug am Bahnsteig? Haltepunkt = Abstand vom Bahnsteiganfang (Sektor A).
  // Nur zeichnen, wenn die errechneten Sektoren zur ÖBB-Angabe passen (z. B. "A-B" oder "C-E (A-B)").
  let offset = 0;
  let total = trainLen;
  if (pi?.stop && pi.length >= trainLen) {
    const off = Math.min(Math.max(0, pi.stop.distance), pi.length - trainLen);
    let pos = 0;
    const hit = pi.sectors.filter((s) => { const a = pos; pos += s.length; return a < off + trainLen - 1 && pos > off + 1; }).map((s) => s.name);
    // ÖBB rundet die Sektorangabe etwas – es reicht, wenn Anfangs- oder End-Sektor übereinstimmt
    const told = (f.sector || '').replace(/\s/g, '').split(/[()]/).filter(Boolean).map((t) => t.split('-'));
    const fits = told.some((t) => t[0] === hit[0] || t[t.length - 1] === hit[hit.length - 1]);
    if (hit.length && (!told.length || fits)) { total = pi.length; offset = off; }
  }
  const px = (m) => Math.round(m * WR_SCALE);
  const sectors = pi && total === pi.length ? `
    <div class="wr-sectors">${pi.sectors.map((s) => `<span style="width:${px(s.length)}px">${esc(s.name)}</span>`).join('')}</div>` : '';
  // Zugteile mit unterschiedlichem Ziel (Zug wird geteilt)
  const dests = [];
  W.forEach((w) => { if (w.dest && dests[dests.length - 1]?.name !== w.dest) dests.push({ name: w.dest, len: 0 }); if (dests.length) dests[dests.length - 1].len += w.length; });
  const split = new Set(W.map((w) => w.dest).filter(Boolean)).size > 1;
  const destRow = split ? `
    <div class="wr-dests" style="padding-left:${px(offset)}px">${dests.map((d) => `<span style="width:${px(d.len)}px">→ ${esc(d.name)}</span>`).join('')}</div>` : '';
  const wagon = (w, n) => {
    const load = WR_LOAD[w.load];
    const cls = w.loco ? 'loco' : w.car ? 'car' : w.business ? 'cls-b' : w.first ? 'cls-1' : 'cls-2';
    const ends = `${n === 0 && (w.cab || w.loco) ? 'nose-l' : ''} ${n === W.length - 1 && (w.cab || w.loco) ? 'nose-r' : ''}`;
    const classTxt = w.loco ? 'Lok' : w.car ? 'Auto' : [w.business && 'B', w.first && '1', w.second && '2'].filter(Boolean).join('/');
    const tip = [w.loco ? 'Lok' : `Wagen ${w.nr || 'ohne Nummer'}`, classTxt && !w.loco ? `${classTxt}. Klasse`.replace('B. Klasse', 'Business').replace('B/1. Klasse', 'Business/1. Klasse') : '',
      load?.[1], ...w.feats.map((x) => x.label), w.closed ? 'gesperrt' : ''].filter(Boolean).join(', ');
    return `<div class="wr-w ${cls} ${ends} ${load ? `load-${load[0]}` : ''} ${w.closed ? 'closed' : ''}" style="width:${px(w.length) - 3}px" title="${esc(tip)}" aria-label="${esc(tip)}">
      <span class="wr-nr">${w.loco ? '' : esc(w.nr || '')}</span>
      <span class="wr-cl">${esc(classTxt)}</span>
      <span class="wr-ic">${w.feats.map((x) => WR_ICON[x.key] || '').join('')}</span>
      ${load ? `<span class="wr-ld" aria-hidden="true">${'●'.repeat(w.load)}${'○'.repeat(3 - w.load)}</span>` : ''}
    </div>`;
  };
  const used = [...new Map(W.flatMap((w) => w.feats).map((x) => [x.key, x])).values()];
  const head = [f.platform && `Gleis ${esc(f.platform)}`, f.sector && `Sektor ${esc(f.sector)}`].filter(Boolean).join(' · ');
  return `
    <div class="wr-head"><b>${head || esc(f.station)}</b>${head && f.station ? `<span>${esc(f.station)}</span>` : ''}</div>
    <div class="wr-scroll" data-offset="${px(offset)}">
      <div class="wr-inner" style="width:${px(total) + 8}px">
        ${sectors}${destRow}
        <div class="wr-train" style="padding-left:${px(offset)}px">${W.map(wagon).join('')}</div>
      </div>
    </div>
    <div class="wr-legend">
      ${f.showLoad ? '<span><i class="lg load-low"></i>gering</span><span><i class="lg load-high"></i>hoch</span><span><i class="lg load-full"></i>voll</span>'
        : '<span class="wr-noload">Für diesen Zug gibt es keine Auslastungsprognose.</span>'}
      <span><i class="lg cls-1"></i>1. Klasse</span>
      ${used.map((x) => `<span>${WR_ICON[x.key] || ''} ${esc(x.label)}</span>`).join('')}
    </div>
    <p class="wr-note">Quelle: ÖBB Live · Auslastung ist eine Prognose · Angaben ohne Gewähr</p>`;
}

const wrPlatforms = new Map();
// Wagenreihung in ein Element laden und den Zug in den sichtbaren Bereich rollen
async function showFormation(box, nr, stationId, when) {
  if (!box.firstElementChild) box.innerHTML = skelRows(2);
  try {
    const f = await api.formation(nr, stationId, when);
    if (!box.isConnected) return;
    // ÖBB Live liefert die Bahnsteigdaten nicht bei jeder Anfrage mit → letzte bekannte merken
    const pk = `${nr}|${stationId}`;
    if (f?.platformInfo) wrPlatforms.set(pk, f.platformInfo);
    else if (f && wrPlatforms.has(pk)) f.platformInfo = wrPlatforms.get(pk);
    const keep = $('.wr-scroll', box)?.scrollLeft;
    box.innerHTML = formationHtml(f);
    const sc = $('.wr-scroll', box);
    if (sc) sc.scrollLeft = keep ?? Math.max(0, +sc.dataset.offset - 16);
  } catch (e) {
    if (box.isConnected) box.innerHTML = `<div class="wr-none">${esc(e.message)}</div>`;
  }
}

// ---------- Fahrtverlauf: Antippen einer Abfahrt zeigt die nächsten Halte mit Live-Zeiten ----------
const openTrips = new Set(); // geöffnete Fahrten (bleiben bei automatischer Aktualisierung offen)
const openFormations = new Set(); // Fahrten mit aufgeklappter Wagenreihung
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
    const board = stops.find((s) => s.idx === +li.dataset.idx); // Halt, an dem man einsteigt
    if (!next.length) { panel.innerHTML = '<div class="note">Endhaltestelle – keine weiteren Halte.</div>'; return; }
    const first = next.slice(0, TRIP_SHOW);
    const rest = next.slice(TRIP_SHOW);
    panel.innerHTML = `
      <div class="trip-title">Nächste Halte</div>
      <ol class="trip-stops">${first.map(tripStopHtml).join('')}</ol>
      ${rest.length ? `
        <ol class="trip-stops trip-rest" hidden>${rest.map(tripStopHtml).join('')}</ol>
        <button class="trip-more">+ ${rest.length} weitere Halt${rest.length > 1 ? 'e' : ''} bis ${esc(next[next.length - 1].stop?.name || '')}</button>` : ''}
      <div class="trip-btns">
        <button class="btn ghost trip-ride">🚆 Ich fahre mit</button>
        ${li.dataset.nr && board?.stop?.id ? `<button class="btn ghost trip-wr" aria-expanded="false">🚃 Wagenreihung & Auslastung</button>` : ''}
      </div>
      <div class="wr" hidden></div>`;
    const wrBtn = $('.trip-wr', panel);
    if (wrBtn) {
      const box = $('.wr', panel);
      const key = tripKey(li);
      const open = (on) => {
        box.hidden = !on;
        wrBtn.setAttribute('aria-expanded', String(on));
        if (on) showFormation(box, li.dataset.nr, board.stop.id, board.dep?.planned || board.arr?.planned || new Date());
      };
      wrBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const on = !openFormations.has(key);
        if (on) openFormations.add(key); else openFormations.delete(key);
        open(on);
      });
      box.addEventListener('click', (e) => e.stopPropagation());
      if (openFormations.has(key)) open(true);
    }
    $('.trip-ride', panel).addEventListener('click', (e) => {
      e.stopPropagation();
      startRide([{ jid: li.dataset.jid, inIdx: +li.dataset.idx }]);
    });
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

// ---------- Verbindung teilen: als Bild oder als Link ----------
const firstRide = (j) => j.legs.find((l) => l.type === 'ride');
// Eindeutiger Schlüssel einer Verbindung (bleibt beim Aktualisieren gleich)
const journeyKey = (j) => `${j.from.dep?.planned?.getTime() || 0}|${firstRide(j)?.line.name || ''}`;
// Kurzform für Links: "17:56|RJX 132"
const journeyPick = (j) => `${fmtTime(j.from.dep?.planned)}|${firstRide(j)?.line.name || ''}`;
const localInputFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function viennaInputValue(d) {
  const p = Object.fromEntries(localInputFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
const isTouchDevice = () => matchMedia('(pointer: coarse)').matches;

// ---------- Kurzlink: https://oeffi.schutting.win/v/<von>-<nach>-<zeit>-<linie> ----------
// von/nach = ÖBB-Haltestellennummer (Basis 36), zeit = Minuten seit 1.1.2020 in österreichischer Ortszeit (Basis 36).
// Der Worker baut daraus für WhatsApp & Co. eine Vorschau-Karte und leitet dann in die App weiter (#/v/…).
const SHARE_ORIGIN = 'https://oeffi.schutting.win';
const EPOCH_2020 = Date.UTC(2020, 0, 1) / 60000;
const stationNo = (lid) => (String(lid || '').match(/@L=(\d+)@/) || [])[1];
const lineCode = (name) => String(name || '').replace(/\s+/g, '');
// Minuten seit 1.1.2020, gezählt in österreichischer Ortszeit (Wanduhr)
function viennaMinutes(date) {
  const [d, hm] = viennaInputValue(date).split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = hm.split(':').map(Number);
  return Date.UTC(y, mo - 1, da, h, mi) / 60000 - EPOCH_2020;
}
function shortCode(j, route) {
  const f = stationNo(route.from.lid);
  const t = stationNo(route.to.lid);
  const dep = j.from.dep?.planned;
  if (!f || !t || !dep) return null;
  return `${(+f).toString(36)}-${(+t).toString(36)}-${viennaMinutes(dep).toString(36)}-${encodeURIComponent(lineCode(firstRide(j)?.line.name))}`;
}
// Kurzlink zurück in Suchparameter übersetzen
function decodeShortCode(code) {
  const [f, t, m, line = ''] = String(code).split('-');
  const ff = parseInt(f, 36); const tt = parseInt(t, 36); const mm = parseInt(m, 36);
  if (!ff || !tt || Number.isNaN(mm)) return null;
  const d = new Date((EPOCH_2020 + mm) * 60000); // UTC-Felder = österreichische Ortszeit
  const p2 = (n) => String(n).padStart(2, '0');
  return {
    from: `A=1@L=${ff}@`, to: `A=1@L=${tt}@`,
    when: `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`,
    pick: `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}|${decodeURIComponent(line)}`,
  };
}

function journeyLink(j, route) {
  const code = shortCode(j, route);
  if (code) return `${SHARE_ORIGIN}/v/${code}`;
  const dep = j.from.dep?.planned;
  return location.origin + location.pathname + href('/route', {
    from: route.from.lid, fromName: route.from.name, to: route.to.lid, toName: route.to.name,
    when: dep ? viennaInputValue(dep) : '', pick: journeyPick(j),
  });
}

const durWords = (m) => (m == null ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`);
// Text für WhatsApp & Co. – bewusst schlicht, ohne Symbole (*fett* wird dort fett dargestellt).
// Die Vorschau-Karte des Links zeigt Strecke und Zeiten zusätzlich groß an.
function journeyText(j) {
  const dep = j.from.dep;
  const arr = j.to.arr;
  const rides = j.legs.filter((l) => l.type === 'ride');
  const day = dep?.planned ? dayFmt.format(dep.planned) : '';
  const pf = (l) => (l.from.dep?.platform ? `, ${pfLabel(l.line)} ${l.from.dep.platform}` : '');
  const lines = [`*${j.from.stop?.name || ''} – ${j.to.stop?.name || ''}*`];
  if (rides.length <= 1) {
    const l = rides[0];
    lines.push(`${day}, ${fmtTime(dep?.planned)} – ${fmtTime(arr?.planned)} Uhr${l ? ` mit ${l.line.name}${pf(l)}` : ''}`);
  } else {
    lines.push(`${day}, ${fmtTime(dep?.planned)} – ${fmtTime(arr?.planned)} Uhr (${durWords(j.duration)}, ${j.changes}× umsteigen)`);
    rides.forEach((l) => lines.push(`${fmtTime(l.from.dep?.planned)} ${l.line.name} ab ${l.from.stop?.name || ''}${pf(l)}`));
  }
  const late = Math.max(dep?.delay || 0, arr?.delay || 0);
  if (j.cancelled) lines.push('Achtung: Ausfall auf der Strecke');
  else if (late > 0) lines.push(`Derzeit ${late} min verspätet`);
  return lines.join('\n');
}

function toast(msg) {
  document.querySelector('.toast')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div class="toast" role="status">${esc(msg)}</div>`);
  setTimeout(() => document.querySelector('.toast')?.remove(), 3500);
}

function closeShareSheet() { document.getElementById('share-sheet')?.remove(); }
function openShareSheet(j, route) {
  closeShareSheet();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="sheet-bg" id="share-sheet">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Verbindung teilen">
        <div class="sheet-title">Verbindung teilen</div>
        <div class="sheet-sub">${esc(j.from.stop?.name || '')} ${fmtTime(j.from.dep?.planned)} → ${esc(j.to.stop?.name || '')} ${fmtTime(j.to.arr?.planned)}</div>
        <button class="sheet-btn" data-act="img">${ICON.image}<span><b>Als Bild</b><small>Übersicht als Foto – sofort lesbar, z. B. in WhatsApp</small></span></button>
        <button class="sheet-btn" data-act="link">${ICON.link}<span><b>Als Link</b><small>Text + Link – der Empfänger sieht Verspätungen live</small></span></button>
        <button class="link-btn sheet-cancel" data-act="close">Abbrechen</button>
      </div>
    </div>`);
  const bg = document.getElementById('share-sheet');
  bg.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (e.target === bg || act === 'close') closeShareSheet();
    else if (act === 'img') shareImage(j, route);
    else if (act === 'link') shareLink(j, route);
  });
}

async function shareLink(j, route) {
  if (await shareText(`${journeyText(j)}\n\n${journeyLink(j, route)}`, 'Text mit Link kopiert – z. B. in WhatsApp einfügen')) closeShareSheet();
}

// Am Handy: Teilen-Menü (z. B. WhatsApp); am PC: in die Zwischenablage. false = abgebrochen
async function shareText(text, copiedMsg) {
  if (isTouchDevice() && navigator.share) {
    try { await navigator.share({ text }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast(copiedMsg);
  } catch {
    window.prompt('Zum Kopieren:', text);
  }
  return true;
}

async function shareImage(j, route) {
  const name = `Verbindung ${fmtTime(j.from.dep?.planned).replace(':', '')}.png`;
  // Am Handy: Teilen-Menü mit Bild
  if (isTouchDevice() && navigator.share && navigator.canShare) {
    try {
      const blob = await journeyImage(j);
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text: journeyText(j).split('\n')[0] });
        closeShareSheet();
        return;
      }
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  // Am PC: in die Zwischenablage (Bild wird direkt im Klick erzeugt), sonst herunterladen
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': journeyImage(j) })]);
    toast('Bild kopiert – in WhatsApp Web mit Strg+V einfügen');
  } catch {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await journeyImage(j));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Bild heruntergeladen');
  }
  closeShareSheet();
}

// Zeichnet die Verbindung als Bild (helles Design, gut lesbar in Chats). Ergebnis: PNG-Blob.
const LINE_COLORS = {
  longdistance: '#e5173f', regional: '#3b6cf6', sbahn: '#0ea5e9', tram: '#d6338a',
  bus: '#64748b', subway: '#16a34a', ship: '#0891b2', sev: '#eab308', other: '#6b7280',
};
async function journeyImage(j) {
  try { await document.fonts?.ready; } catch { /* egal */ }
  const W = 540;
  const PAD = 26;
  const S = 2; // doppelte Auflösung für scharfe Schrift
  const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const C = { text: '#12151c', muted: '#6b7280', faint: '#9aa1ad', line: '#e5e7eb', ok: '#059669', warn: '#d97706', bad: '#dc2626' };
  const dep = j.from.dep;
  const arr = j.to.arr;

  const font = (ctx, size, weight = 400) => { ctx.font = `${weight} ${size}px ${FONT}`; };
  const fit = (ctx, text, maxW) => {
    let t = String(text || '');
    if (ctx.measureText(t).width <= maxW) return t;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
    return `${t}…`;
  };
  const evColor = (ev) => (ev?.cancelled || ev?.delay >= 5 ? C.bad : ev?.delay >= 2 ? C.warn : C.ok);
  const evText = (ev) => {
    if (!ev) return '';
    if (ev.cancelled) return 'Ausfall';
    if (ev.delay == null) return '';
    if (ev.delay <= 0) return ev.delay < 0 ? fmtTime(ev.realtime) : 'pünktlich';
    return `+${ev.delay}′ · ${fmtTime(ev.realtime)}`;
  };
  const roundRect = (ctx, x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  };

  // Zeichnet alles; mit draw=false wird nur die nötige Höhe ermittelt
  function paint(ctx, draw) {
    let y = 0;
    const TX = PAD + 74; // Textspalte der Haltestellen
    if (draw) {
      const g = ctx.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, '#e5173f'); g.addColorStop(1, '#ff7a3d');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, 58);
      ctx.fillStyle = '#fff'; font(ctx, 20, 800); ctx.textBaseline = 'middle';
      ctx.fillText('🚆 Öffi Live', PAD, 29);
      font(ctx, 14, 600); ctx.textAlign = 'right';
      ctx.fillText(dep?.planned ? dayFmt.format(dep.planned) : '', W - PAD, 29);
      ctx.textAlign = 'left';
    }
    y = 58 + 30;
    ctx.textBaseline = 'alphabetic';
    // Titel
    font(ctx, 22, 800);
    if (draw) { ctx.fillStyle = C.text; ctx.fillText(fit(ctx, j.from.stop?.name, W - 2 * PAD), PAD, y); }
    y += 26;
    font(ctx, 17, 600);
    if (draw) { ctx.fillStyle = C.muted; ctx.fillText(fit(ctx, `→ ${j.to.stop?.name || ''}`, W - 2 * PAD), PAD, y); }
    y += 44;
    // Große Zeiten mit Dauer
    font(ctx, 38, 800);
    if (draw) {
      ctx.fillStyle = C.text;
      ctx.fillText(fmtTime(dep?.planned), PAD, y);
      ctx.textAlign = 'right'; ctx.fillText(fmtTime(arr?.planned), W - PAD, y); ctx.textAlign = 'left';
      const x1 = PAD + 118; const x2 = W - PAD - 118; const my = y - 13;
      const g2 = ctx.createLinearGradient(x1, 0, x2, 0);
      g2.addColorStop(0, C.ok); g2.addColorStop(1, '#e5173f');
      ctx.strokeStyle = g2; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x1, my); ctx.lineTo(x2, my); ctx.stroke();
      font(ctx, 14, 700);
      const dur = `⏱ ${fmtDur(j.duration)}`;
      const dw = ctx.measureText(dur).width + 20;
      ctx.fillStyle = '#fff'; roundRect(ctx, (W - dw) / 2, my - 13, dw, 26, 13); ctx.fill();
      ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = C.text; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(dur, W / 2, my); ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
    }
    y += 24;
    font(ctx, 14, 700);
    if (draw) {
      ctx.fillStyle = evColor(dep); ctx.fillText(evText(dep), PAD, y);
      ctx.textAlign = 'right'; ctx.fillStyle = evColor(arr); ctx.fillText(evText(arr), W - PAD, y); ctx.textAlign = 'left';
      ctx.fillStyle = C.muted; ctx.textAlign = 'center'; font(ctx, 13, 600);
      ctx.fillText(j.changes === 0 ? 'direkt' : `${j.changes}× umsteigen`, W / 2, y); ctx.textAlign = 'left';
    }
    y += 22;
    if (draw) { ctx.fillStyle = C.line; ctx.fillRect(PAD, y, W - 2 * PAD, 1); }
    y += 26;

    // Teilstrecken als Zeitleiste
    const stopRow = (ev, name, platform, label, color) => {
      font(ctx, 17, 800);
      if (draw) {
        ctx.fillStyle = C.text; ctx.fillText(fmtTime(ev?.planned), PAD, y);
        ctx.fillStyle = '#fff'; ctx.strokeStyle = color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(TX - 14, y - 6, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      const pf = platform ? `${/^\d/.test(platform) ? `${label} ` : ''}${platform}` : '';
      font(ctx, 13, 600);
      const pfW = pf ? ctx.measureText(pf).width + 8 : 0;
      font(ctx, 16, 700);
      if (draw) {
        ctx.fillStyle = C.text; ctx.fillText(fit(ctx, name, W - PAD - TX - pfW), TX, y);
        if (pf) { font(ctx, 13, 600); ctx.fillStyle = ev?.platformChanged ? C.bad : C.muted; ctx.textAlign = 'right'; ctx.fillText(pf, W - PAD, y); ctx.textAlign = 'left'; }
      }
      const et = evText(ev);
      if (et && et !== 'pünktlich') {
        y += 18; font(ctx, 12.5, 700);
        if (draw) { ctx.fillStyle = evColor(ev); ctx.fillText(et, PAD, y); }
      } else if (et === 'pünktlich') {
        y += 18; font(ctx, 12.5, 700);
        if (draw) { ctx.fillStyle = C.ok; ctx.fillText('pünktlich', PAD, y); }
      }
    };

    j.legs.forEach((l) => {
      if (l.type === 'ride') {
        const color = LINE_COLORS[l.line.type] || LINE_COLORS.other;
        const top = y - 6;
        const label = pfLabel(l.line);
        stopRow(l.from.dep, l.from.stop?.name, l.from.dep?.platform, label, color);
        y += 30;
        // Linie + Richtung
        font(ctx, 13.5, 800);
        const bw = ctx.measureText(l.line.name).width + 16;
        if (draw) {
          ctx.fillStyle = color; roundRect(ctx, TX, y - 17, bw, 24, 6); ctx.fill();
          ctx.fillStyle = l.line.type === 'sev' ? '#111' : '#fff'; ctx.fillText(l.line.name, TX + 8, y);
        }
        font(ctx, 13.5, 500);
        const extra = `→ ${l.direction || ''}${l.stops.length ? ` · ${l.stops.length} Zwischenhalt${l.stops.length > 1 ? 'e' : ''}` : ''}`;
        if (draw) {
          ctx.fillStyle = C.muted; ctx.fillText(fit(ctx, extra, W - PAD - TX - bw - 10), TX + bw + 10, y);
          if (l.cancelled) { font(ctx, 13, 800); ctx.fillStyle = C.bad; ctx.fillText('Fällt aus', TX, y + 20); }
        }
        if (l.cancelled) y += 20;
        y += 34;
        stopRow(l.to.arr, l.to.stop?.name, l.to.arr?.platform, label, color);
        if (draw) {
          ctx.strokeStyle = color; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(TX - 14, top + 6); ctx.lineTo(TX - 14, y - (evText(l.to.arr) ? 24 : 12)); ctx.stroke();
        }
        y += 30;
      } else {
        font(ctx, 13.5, 600);
        const txt = l.type === 'transfer'
          ? `↔ Umstieg${l.duration ? ` · ${l.duration} min` : ''}`
          : `🚶 Fußweg${l.duration ? ` ${l.duration} min` : ''}${l.distance ? ` · ${l.distance} m` : ''}`;
        if (draw) { ctx.fillStyle = C.muted; ctx.fillText(txt, TX, y - 4); }
        y += 28;
      }
    });

    // Fußzeile
    if (draw) { ctx.fillStyle = C.line; ctx.fillRect(PAD, y - 6, W - 2 * PAD, 1); }
    y += 18;
    font(ctx, 12.5, 600);
    if (draw) {
      ctx.fillStyle = C.faint;
      ctx.fillText(`Stand ${fmtTime(new Date())} · Echtzeit ohne Gewähr`, PAD, y);
      ctx.textAlign = 'right'; ctx.fillStyle = '#e5173f'; ctx.fillText('oeffi.schutting.win', W - PAD, y); ctx.textAlign = 'left';
    }
    return y + PAD;
  }

  const measure = document.createElement('canvas').getContext('2d');
  const H = Math.ceil(paint(measure, false));
  const canvas = document.createElement('canvas');
  canvas.width = W * S;
  canvas.height = H * S;
  const ctx = canvas.getContext('2d');
  ctx.scale(S, S);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  paint(ctx, true);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Bild konnte nicht erstellt werden.'))), 'image/png'));
}

// Teilstrecken einer Verbindung für den Mitfahr-Modus
const rideLegs = (j) => j.legs.filter((l) => l.type === 'ride' && l.jid)
  .map((l) => ({ jid: l.jid, inId: l.from.stop?.id, outId: l.to.stop?.id }));

function journeyCard(j, idx, open, picked = false) {
  const dep = j.from.dep;
  const arr = j.to.arr;
  const dayNote = dep?.planned && !sameDay(dep.planned, new Date()) ? `${dayFmt.format(dep.planned)} · ` : '';
  return `
    <article class="card jny ${j.cancelled ? 'is-cncl' : ''} ${picked ? 'picked' : ''}" data-jcard="${idx}">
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
      <div class="legs" ${open ? '' : 'hidden'}>
        <div class="jny-share">
          ${rideLegs(j).length ? `<button class="btn ghost" data-ride="${idx}">🚆 Ich bin unterwegs</button>` : ''}
          <button class="btn ghost" data-share="${idx}">${ICON.share} Teilen</button>
        </div>
        ${legsHtml(j)}
      </div>
    </article>`;
}

function renderRoute(params) {
  const from = params.get('from') ? { lid: params.get('from'), name: params.get('fromName') || '' } : null;
  const to = params.get('to') ? { lid: params.get('to'), name: params.get('toName') || '' } : null;
  const arrival = params.get('arr') === '1';
  const when = params.get('when') || '';
  const pick = params.get('pick') || ''; // geteilte Verbindung, z. B. "17:56|RJX 132"
  const live = !when || !!pick; // geteilte Verbindungen werden trotz fester Zeit live aktualisiert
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
  const opened = new Set(); // Schlüssel der aufgeklappten Verbindungen
  let pickedKey = null;
  let scrolledToPick = false;

  function draw() {
    out.innerHTML = list.length ? `
      ${earlier ? '<div class="pager"><button class="btn ghost" id="earlier">↑ Frühere Verbindungen</button></div>' : ''}
      ${list.map((j, i) => journeyCard(j, i, opened.has(journeyKey(j)), journeyKey(j) === pickedKey)).join('')}
      ${later ? '<div class="pager"><button class="btn ghost" id="later">↓ Spätere Verbindungen</button></div>' : ''}`
      : '<div class="empty"><span class="big-ico">🤷</span>Keine Verbindungen gefunden.</div>';
    $$('.jny-head', out).forEach((b) => b.addEventListener('click', () => {
      const key = journeyKey(list[+b.dataset.idx]);
      if (opened.has(key)) opened.delete(key); else opened.add(key);
      b.setAttribute('aria-expanded', String(opened.has(key)));
      b.nextElementSibling.hidden = !opened.has(key);
    }));
    $$('[data-share]', out).forEach((b) => b.addEventListener('click', () => openShareSheet(list[+b.dataset.share], { from, to })));
    $$('[data-ride]', out).forEach((b) => b.addEventListener('click', () => startRide(rideLegs(list[+b.dataset.ride]))));
    $('#later', out)?.addEventListener('click', () => page('later'));
    $('#earlier', out)?.addEventListener('click', () => page('earlier'));
  }

  async function load() {
    try {
      const res = await api.journeys(from.lid, to.lid, { when: fromLocalInput(when), arrival });
      list = res.journeys;
      later = res.later;
      earlier = res.earlier;
      // Geteilte Verbindung suchen, hervorheben und aufklappen
      if (pick && !pickedKey) {
        const norm = (s) => s.replace(/\s+/g, '');
        const hit = list.find((j) => norm(journeyPick(j)) === norm(pick));
        if (hit) { pickedKey = journeyKey(hit); opened.add(pickedKey); }
      }
      // Kurzlinks enthalten keine Namen – aus dem Ergebnis übernehmen
      if (list.length && (!from.name || !to.name)) {
        from.name = from.name || list[0].from.stop?.name || '';
        to.name = to.name || list[0].to.stop?.name || '';
        $('#from input').value = from.name;
        $('#to input').value = to.name;
        document.title = `${from.name} → ${to.name} · Öffi Live`;
      }
      draw();
      if (pickedKey && !scrolledToPick) {
        scrolledToPick = true;
        $('.jny.picked', out)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      setStatus(status, liveStatus(live));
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
      else { list = res.journeys.concat(list); earlier = res.earlier; }
      draw();
      setStatus(status, liveStatus(false));
    } catch (e) {
      setStatus(status, esc(e.message), true);
    }
  }

  out.innerHTML = skeleton(4);
  load();
  if (live) setRefresh(load, 60);
}

// ---------- Mitfahr-Modus „Ich fahre mit“: Anzeige wie im Railjet (nächster Halt, Ankunft, Umstieg) ----------
// Die Fahrt wird lokal gemerkt ({ legs: [{ jid, inIdx | inId, outId }], until }) und alle 30 s live nachgeladen.
let rideTimer = null;
let wakeLock = null;
let wakeWanted = false;
function stopRide() {
  clearInterval(rideTimer);
  rideTimer = null;
  wakeWanted = false;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}
async function requestWake() {
  try { wakeLock = await navigator.wakeLock.request('screen'); return true; } catch { return false; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && wakeWanted && (!wakeLock || wakeLock.released)) requestWake(); });

const activeRide = () => {
  const r = store.get('ride', null);
  return r && r.legs?.length && Date.now() < r.until ? r : null;
};
function startRide(legs, { shared = false, replace = false } = {}) {
  if (!legs.length) return;
  store.set('ride', { legs, until: Date.now() + 6 * 3600000, ...(shared ? { shared: true } : {}) });
  if (replace) { history.replaceState(null, '', '#/ride'); render(); } else go('/ride');
}

// ---------- Fahrt teilen: Kurzlink /f/<teil>.<teil> – je Teilstrecke Einstieg-Ausstieg-Abfahrtszeit-Linie ----------
// Gespeichert wird nichts: Der Empfänger sucht die Fahrten anhand der Abfahrtstafel am Einstiegshalt wieder heraus.
function rideCode(ride, data, k) {
  const parts = [];
  for (let n = k; n < ride.legs.length; n++) {
    const d = data[n];
    if (!d?.seg.length) return null;
    const a = d.seg[0];
    const b = d.seg[d.seg.length - 1];
    const dep = a.dep?.planned;
    if (!a.stop?.id || !b.stop?.id || !dep) return null;
    parts.push(`${(+a.stop.id).toString(36)}-${(+b.stop.id).toString(36)}-${viennaMinutes(dep).toString(36)}-${encodeURIComponent(lineCode(d.det.line.name))}`);
  }
  return parts.join('.');
}

async function shareRide(ride, data, k) {
  const code = rideCode(ride, data, k);
  if (!code) { toast('Fahrt noch nicht geladen – bitte kurz warten.'); return; }
  const last = data[ride.legs.length - 1];
  const exit = last.seg[last.seg.length - 1];
  const arrT = evTime(exit.arr) || evTime(exit.dep);
  const cur = data[k];
  const lines = [
    '*Bin unterwegs*',
    `${cur.det.line.name} → ${exit.stop?.name || ''}${arrT ? `, an ${fmtTime(arrT)} Uhr` : ''}`,
    'Hier live mitverfolgen:',
    '',
    `${SHARE_ORIGIN}/f/${code}`,
  ];
  await shareText(lines.join('\n'), 'Text mit Link kopiert – z. B. in WhatsApp einfügen');
}

// ---------- „In welchem Zug sitze ich?“ – Standort mit den berechneten Zugpositionen der ÖBB vergleichen ----------
const RAIL_TYPES = ['longdistance', 'regional', 'sbahn'];
function freshPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('Standort wird von diesem Browser nicht unterstützt.')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed }),
      () => reject(new Error('Standort nicht verfügbar oder nicht freigegeben.')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 }, // im fahrenden Zug muss der Standort frisch sein
    );
  });
}
const kmText = (m) => (m < 950 ? `ca. ${Math.max(50, Math.round(m / 50) * 50)} m` : `ca. ${(m / 1000).toFixed(1).replace('.', ',')} km`);

function renderFind() {
  document.title = 'In welchem Zug sitze ich? · Öffi Live';
  main.innerHTML = `
    <section class="hero"><h1>In welchem Zug sitze ich?</h1>
      <div class="hero-sub">Die App vergleicht deinen Standort mit den Live-Positionen der Züge.</div></section>
    ${activeRide() ? '<a class="card ride-banner" href="#/ride"><span class="rb-ico">🚆</span><span><b>Du bist unterwegs</b><small>Zurück zur Anzeige „Nächster Halt“</small></span><span class="rb-go">›</span></a>' : ''}
    <div id="find-out"><div class="empty"><span class="big-ico">📍</span>Standort wird ermittelt …</div></div>
    <button class="btn ghost block" id="find-again" hidden>↻ Erneut suchen</button>
    <p class="hint find-hint">Die Positionen der Züge berechnet die ÖBB aus Fahrplan und Echtzeit – sie sind geschätzt und können
      einige hundert Meter abweichen. Steht dein Zug gerade oder ist er verspätet, kann ein anderer näher scheinen: dann einfach den richtigen antippen.</p>`;
  const out = $('#find-out');
  const again = $('#find-again');
  again.addEventListener('click', search);
  let found = [];

  async function search() {
    again.hidden = true;
    out.innerHTML = '<div class="empty"><span class="big-ico">📍</span>Standort wird ermittelt …</div>';
    try {
      const pos = await freshPosition();
      out.innerHTML = '<div class="empty"><span class="big-ico">🔎</span>Suche Züge in deiner Nähe …</div>';
      const all = await api.vehiclesNear(pos.lat, pos.lon, 4000);
      const rail = all.filter((v) => RAIL_TYPES.includes(v.line.type) && v.distance <= 4000).slice(0, 6);
      const other = all.filter((v) => !RAIL_TYPES.includes(v.line.type) && v.distance <= 800).slice(0, 5);
      found = [...rail, ...other];
      // eindeutig? nächster Zug klar näher als der zweitnächste
      const sure = rail[0] && rail[0].distance < 1500 && (!rail[1] || rail[1].distance > rail[0].distance * 2 + 300);
      const item = (v, n, best) => `
        <li><button class="find-item ${best ? 'best' : ''}" data-i="${n}">
          <span class="fi-main">${lineBadge(v.line)}<span class="fi-dir">→ ${esc(v.direction)}</span></span>
          <span class="fi-sub">${v.from && v.to ? `zwischen ${esc(v.from)} und ${esc(v.to)}` : v.to ? `nächster Halt ${esc(v.to)}` : ''}</span>
          <span class="fi-dist">${best ? '<b>Wahrscheinlich dein Zug</b> · ' : ''}${kmText(v.distance)} entfernt</span>
        </button></li>`;
      out.innerHTML = `
        ${pos.acc > 300 ? `<div class="note">Dein Standort ist ungenau (± ${Math.round(pos.acc)} m) – das Ergebnis ist unsicher.</div>` : ''}
        ${rail.length ? `
          <div class="section-title">${sure ? 'Gefunden' : rail.length > 1 ? 'Welcher davon ist es?' : 'Zug in der Nähe'}</div>
          <ul class="find-list">${rail.map((v, n) => item(v, n, sure && n === 0)).join('')}</ul>`
        : '<div class="empty"><span class="big-ico">🤷</span>Kein Zug im Umkreis von 4 km gefunden.</div>'}
        ${other.length ? `
          <div class="section-title">Bus, Straßenbahn & U-Bahn in der Nähe</div>
          <ul class="find-list">${other.map((v, n) => item(v, rail.length + n, false)).join('')}</ul>` : ''}`;
    } catch (e) {
      out.innerHTML = `<div class="empty"><span class="big-ico">⚠️</span>${esc(e.message)}</div>`;
    }
    again.hidden = false;
  }

  // Auswahl: Fahrt laden, zuletzt verlassenen Halt als „Einstieg“ nehmen und die Zug-Anzeige starten
  out.addEventListener('click', async (e) => {
    const btn = e.target.closest('.find-item');
    if (!btn) return;
    const v = found[+btn.dataset.i];
    btn.classList.add('loading');
    try {
      const det = await api.journeyDetails(v.jid);
      const now = Date.now();
      let start = det.stops[0];
      for (const s of det.stops) { if ((evTime(s.dep) || evTime(s.arr) || Infinity) <= now) start = s; else break; }
      if (start === det.stops[det.stops.length - 1]) start = det.stops[Math.max(0, det.stops.length - 2)];
      startRide([{ jid: v.jid, inIdx: start.idx }]);
    } catch (err) {
      btn.classList.remove('loading');
      out.insertAdjacentHTML('afterbegin', `<div class="note">${esc(err.message)}</div>`);
    }
  });
  search();
}

// Geteilten Fahrt-Link öffnen: Fahrten an den Einstiegshalten suchen und Zug-Anzeige starten
async function renderRideLink(code) {
  document.title = 'Geteilte Fahrt · Öffi Live';
  main.innerHTML = `<div class="fis"><div class="fis-msg">🚆 Geteilte Fahrt wird gesucht …</div></div>`;
  try {
    const legs = [];
    for (const part of code.split('.')) {
      const [i, o, m, line = ''] = part.split('-');
      const inId = parseInt(i, 36); const outId = parseInt(o, 36); const mm = parseInt(m, 36);
      if (!inId || !outId || Number.isNaN(mm)) throw new Error('Der Link ist unvollständig.');
      const wall = new Date((EPOCH_2020 + mm) * 60000); // UTC-Felder = österreichische Ortszeit
      const p2 = (n) => String(n).padStart(2, '0');
      const hm = `${p2(wall.getUTCHours())}:${p2(wall.getUTCMinutes())}`;
      const when = new Date(`${wall.getUTCFullYear()}-${p2(wall.getUTCMonth() + 1)}-${p2(wall.getUTCDate())}T${hm}`);
      const deps = await api.departures(`A=1@L=${inId}@`, { when: new Date(when - 60000), duration: 30, max: 40 });
      const want = decodeURIComponent(line);
      const hit = deps.find((d) => lineCode(d.line.name) === want && fmtTime(d.planned) === hm)
        || deps.find((d) => lineCode(d.line.name) === want);
      if (!hit?.id) throw new Error(`Die Fahrt ${want} um ${hm} wurde nicht gefunden.`);
      legs.push({ jid: hit.id, inIdx: hit.stopIdx, outId: String(outId) });
    }
    startRide(legs, { shared: true, replace: true });
  } catch (e) {
    main.innerHTML = `<div class="empty"><span class="big-ico">🤷</span>${esc(e.message)}<br>
      <a class="link-btn" href="#/">Zur Startseite</a></div>`;
  }
}
const FIS_SHOW = 4; // so viele Zwischenhalte zeigt die Zug-Anzeige zugeklappt
const evTime = (ev) => (ev ? +(ev.realtime || ev.planned) || null : null); // als Millisekunden-Zahl
// Teilstück der Fahrt zwischen Ein- und Ausstieg
function rideSegment(stops, leg) {
  let a = leg.inIdx != null ? stops.findIndex((s) => s.idx === leg.inIdx)
    : leg.inId ? stops.findIndex((s) => s.stop?.id === leg.inId) : 0;
  if (a < 0) a = 0;
  let b = leg.outId ? stops.findIndex((s, i) => i > a && s.stop?.id === leg.outId) : stops.length - 1;
  if (b < 0) b = stops.length - 1;
  return stops.slice(a, b + 1);
}
// Wo ist der Zug gerade? phase: wait (vor Abfahrt) · at (steht an Halt) · moving (fährt) · arrived
function ridePhase(seg, now = Date.now()) {
  const dep0 = evTime(seg[0]?.dep);
  if (dep0 && now < dep0) return { phase: 'wait', i: 0 };
  for (let i = 1; i < seg.length; i++) {
    const s = seg[i];
    if ((s.arr || s.dep)?.cancelled) continue;
    const a = evTime(s.arr) || evTime(s.dep);
    const d = i === seg.length - 1 ? a : evTime(s.dep) || a;
    if (!a) continue;
    if (now < a) return { phase: 'moving', i };
    if (now < d) return { phase: 'at', i };
  }
  return { phase: 'arrived', i: seg.length - 1 };
}
const hmHtml = (d) => { const t = fmtTime(d); return t.length === 5 ? `<b>${t.slice(0, 2)}</b>${t.slice(2)}` : t; };
const minsUntil = (t) => Math.max(0, Math.ceil((t - Date.now()) / 60000));
const inText = (t) => {
  const m = minsUntil(t);
  if (m <= 0) return 'jetzt';
  return m < 60 ? `in <b>${m}</b> min` : `in <b>${fmtDur(m)}</b> h`;
};

function clockSvg() {
  const ticks = Array.from({ length: 12 }, (_, i) =>
    `<line x1="50" y1="${i % 3 ? 7 : 5}" x2="50" y2="${i % 3 ? 14 : 17}" transform="rotate(${i * 30} 50 50)" class="${i % 3 ? '' : 'q'}"/>`).join('');
  return `<svg class="fis-clock" viewBox="0 0 100 100" aria-hidden="true">${ticks}
    <line class="hh" x1="50" y1="56" x2="50" y2="28"/><line class="mm" x1="50" y1="58" x2="50" y2="12"/>
    <line class="ss" x1="50" y1="62" x2="50" y2="10"/><circle cx="50" cy="50" r="2.6"/></svg>`;
}
function setClock(root) {
  const svg = $('.fis-clock', root);
  if (!svg) return;
  const [h, m, s] = secFmt.format(new Date()).split(':').map(Number);
  $('.hh', svg).setAttribute('transform', `rotate(${(h % 12) * 30 + m / 2} 50 50)`);
  $('.mm', svg).setAttribute('transform', `rotate(${m * 6 + s / 10} 50 50)`);
  $('.ss', svg).setAttribute('transform', `rotate(${s * 6} 50 50)`);
}

// Zeit-Spalte: Echtzeit (orange bei Verspätung) und darunter die durchgestrichene Plan-Zeit
function fisTime(ev, word, big = false) {
  if (!ev) return '';
  if (ev.cancelled) return `<div class="fis-rt bad">entfällt</div><div class="fis-pl">${hmHtml(ev.planned)} ${word}</div>`;
  const late = ev.delay > 0;
  return `<div class="fis-rt ${late ? 'late' : ''} ${big ? 'big' : ''}">${hmHtml(evTime(ev))} ${word}</div>
    ${late || (ev.delay < 0) ? `<div class="fis-pl">${fmtTime(ev.planned)} ${word}</div>` : ''}`;
}

function renderRide() {
  const ride = activeRide();
  document.title = 'Ich fahre mit · Öffi Live';
  if (!ride) {
    main.innerHTML = `<div class="empty"><span class="big-ico">🚆</span>Keine aktive Fahrt.<br>
      Unter <b>Abfahrten</b> eine Fahrt antippen und „Ich fahre mit“ wählen – oder bei einer <b>Verbindung</b> „Ich bin unterwegs“.<br>
      <a class="btn block find-btn" href="#/find" style="margin-top:14px">🚆 In welchem Zug sitze ich?</a></div>`;
    return;
  }
  main.innerHTML = `
    <div id="fis" class="fis">${skelRows(3)}</div>
    <div id="fis-change"></div>
    <button class="btn ghost block ride-wr-btn" id="ride-wr" hidden aria-expanded="false">🚃 Wagenreihung & Auslastung</button>
    <div class="card wr ride-wr" id="ride-wr-box" hidden></div>
    <button class="btn block ride-share" id="ride-share">${ICON.share} Fahrt teilen</button>
    <div class="ride-tools">
      <button class="btn ghost" id="wake" aria-pressed="false">💡 Bildschirm anlassen</button>
      <button class="btn ghost" id="ride-end">Fahrt beenden</button>
    </div>
    <a class="link-btn ride-find" href="#/find">🔎 Anderer Zug? Zug per Standort suchen</a>
    <div class="status" id="status"></div>
    <p class="hint ride-hint">${ride.shared ? 'Geteilte Fahrt: Angezeigt wird der Fahrplan dieser Fahrt mit Echtzeit, nicht der Standort einer Person. ' : ''}Zeiten aus der ÖBB-Fahrplanauskunft mit Echtzeit – die Anzeige rechnet live mit und lädt alle 30 Sekunden neu.</p>`;

  const fis = $('#fis');
  const status = $('#status');
  const data = []; // je Teilstrecke: { det, seg }
  $('#ride-share').addEventListener('click', () => shareRide(ride, data, currentLeg()));
  let alerted = '';
  let showAll = false; // alle weiteren Halte aufgeklappt?
  let showPast = false; // vergangene Halte aufgeklappt?
  let showAfter = false; // Weiterfahrt nach dem Ausstieg aufgeklappt?
  fis.addEventListener('click', (e) => {
    if (e.target.closest('[data-more]')) showAll = !showAll;
    else if (e.target.closest('[data-past]')) showPast = !showPast;
    else if (e.target.closest('[data-after]')) showAfter = !showAfter;
    else return;
    draw();
  });

  // Wagenreihung & Auslastung: am Einstiegshalt (vor Abfahrt) bzw. am nächsten Halt
  const wrBtn = $('#ride-wr');
  const wrBox = $('#ride-wr-box');
  let wrOpen = false;
  let wrKey = '';
  function updateWr(force) {
    const k = currentLeg();
    const d = data[k];
    const ok = d?.seg.length && hasFormation(d.det.line);
    wrBtn.hidden = !ok;
    wrBox.hidden = !ok || !wrOpen;
    if (!ok || !wrOpen) return;
    const { phase, i } = ridePhase(d.seg);
    const s = phase === 'wait' ? d.seg[0] : d.seg[i];
    if (!s?.stop?.id) return;
    const key = `${k}|${s.stop.id}`;
    if (!force && key === wrKey) return;
    if (key !== wrKey) wrBox.innerHTML = '';
    wrKey = key;
    showFormation(wrBox, d.det.line.num, s.stop.id, s.dep?.planned || s.arr?.planned || new Date());
  }
  wrBtn.addEventListener('click', () => {
    wrOpen = !wrOpen;
    wrBtn.setAttribute('aria-expanded', String(wrOpen));
    updateWr(true);
  });

  $('#ride-end').addEventListener('click', () => { store.set('ride', null); stopRide(); go('/'); });
  const wakeBtn = $('#wake');
  if (!('wakeLock' in navigator)) wakeBtn.hidden = true;
  wakeBtn.addEventListener('click', async () => {
    if (wakeWanted) { wakeWanted = false; wakeLock?.release().catch(() => {}); wakeLock = null; }
    else wakeWanted = await requestWake();
    wakeBtn.setAttribute('aria-pressed', String(wakeWanted));
  });

  // aktuelle Teilstrecke: die erste, deren Ausstieg noch nicht vorbei ist
  function currentLeg() {
    for (let k = 0; k < ride.legs.length; k++) {
      const d = data[k];
      if (!d) return k;
      const last = d.seg[d.seg.length - 1];
      if (Date.now() < (evTime(last?.arr) || evTime(last?.dep) || 0) + 60000) return k;
    }
    return ride.legs.length - 1;
  }

  function draw() {
    const k = currentLeg();
    const d = data[k];
    if (!d) return;
    const { det, seg } = d;
    if (!seg.length) { fis.innerHTML = '<div class="fis-msg">Für diese Fahrt gibt es keine Halte mehr.</div>'; return; }
    const { phase, i } = ridePhase(seg);
    const exit = seg[seg.length - 1];
    const cur = seg[i];
    const isExit = i === seg.length - 1;
    const curEv = phase === 'wait' || phase === 'at' ? cur.dep || cur.arr : cur.arr || cur.dep;
    const word = phase === 'wait' || phase === 'at' ? 'ab' : 'an';
    const label = phase === 'wait' ? 'Abfahrt' : phase === 'at' ? (isExit ? 'Angekommen' : 'Halt') : phase === 'arrived' ? 'Angekommen' : isExit ? 'Nächster Halt · Ausstieg' : 'Nächster Halt';
    const pf = platformHtml(curEv, pfLabel(det.line));
    const exitArr = evTime(exit.arr) || evTime(exit.dep);

    // Vibration kurz vor dem Ausstieg (einmal je Teilstrecke)
    if (isExit && phase === 'moving' && minsUntil(exitArr) <= 2 && alerted !== `${k}`) {
      alerted = `${k}`;
      navigator.vibrate?.([250, 120, 250]);
    }

    const upcoming = phase === 'arrived' ? [] : seg.slice(i + 1, -1).filter((s) => s !== exit);
    const shown = showAll ? upcoming : upcoming.slice(0, FIS_SHOW);
    const past = phase === 'wait' ? [] : seg.slice(0, i); // schon passierte Halte dieser Teilstrecke
    const after = det.stops.slice(det.stops.indexOf(exit) + 1); // Halte, an denen der Zug nach dem Ausstieg noch hält
    const afterLast = after[after.length - 1];
    const row = (s, cls, inner, t) => `
      <div class="fis-row ${cls}">
        <div class="fis-t">${t}</div>
        <div class="fis-r"><i></i></div>
        <div class="fis-n">${inner}</div>
      </div>`;

    fis.innerHTML = `
      <div class="fis-top t-${esc(det.line.type)}">
        ${lineBadge(det.line)}
        <span class="fis-dir">→ ${esc(det.direction)}</span>
        ${ride.legs.length > 1 ? `<span class="fis-leg">${k + 1}/${ride.legs.length}</span>` : ''}
      </div>
      ${row(null, 'fis-head', `<div class="fis-remain">${phase === 'arrived' ? '' : `bis ${esc(exit.stop?.name || '')}<br><b>${inText(exitArr)}</b>`}</div>`, clockSvg())}
      ${past.length ? row(null, 'fis-toggle fis-past-tg', `<button class="fis-more" data-past>${showPast
        ? '▾ Vergangene Halte ausblenden'
        : `▴ ${past.length} vergangene${past.length > 1 ? '' : 'r'} Halt${past.length > 1 ? 'e' : ''} anzeigen`}</button>`, '') : ''}
      ${showPast && past.length ? `<div class="fis-list fis-past">${past.map((s, n) => row(s, (s.dep || s.arr)?.cancelled ? 'is-cncl' : '',
        `<div class="fis-name">${esc(s.stop?.name || '')}</div>`, fisTime(n === 0 ? s.dep || s.arr : s.arr || s.dep, n === 0 ? 'ab' : 'an'))).join('')}</div>` : ''}
      ${row(cur, `is-next ${isExit ? 'is-exit' : ''} ${phase}`, `
          <div class="fis-lbl">${label}</div>
          <div class="fis-big">${esc(cur.stop?.name || '')}</div>
          ${pf ? `<div class="fis-pf">${pf}</div>` : ''}`,
        `${phase === 'arrived' ? '' : `<div class="fis-in">${phase === 'at' ? 'Abfahrt ' : ''}${inText(evTime(curEv))}</div>`}${fisTime(curEv, word, true)}`)}
      <div class="fis-list ${upcoming.length > shown.length ? 'more' : ''}">
        ${shown.map((s) => row(s, (s.arr || s.dep)?.cancelled ? 'is-cncl' : '', `<div class="fis-name">${esc(s.stop?.name || '')}</div>`, fisTime(s.arr || s.dep, 'an'))).join('')}
      </div>
      ${upcoming.length > FIS_SHOW ? row(null, 'fis-toggle', `<button class="fis-more" data-more>${showAll
        ? '▴ Weniger Halte anzeigen'
        : `▾ ${upcoming.length - shown.length} weitere Halt${upcoming.length - shown.length > 1 ? 'e' : ''} anzeigen`}</button>`, '') : ''}
      ${isExit ? '' : row(exit, `fis-final ${after.length ? 'cont' : ''}`, `<div class="fis-name">${esc(exit.stop?.name || '')}</div>
          <div class="fis-exit-tag">⇥ Dein Ausstieg</div>`, fisTime(exit.arr || exit.dep, 'an'))}
      ${after.length ? row(null, 'fis-toggle fis-after-tg', `<button class="fis-more" data-after>${showAfter
        ? '▴ Weiterfahrt ausblenden'
        : `▾ Zug fährt weiter: ${after.length} Halt${after.length > 1 ? 'e' : ''} bis ${esc(afterLast.stop?.name || '')}`}</button>`, '') : ''}
      ${showAfter && after.length ? `<div class="fis-list fis-after">${after.map((s) => row(s, (s.arr || s.dep)?.cancelled ? 'is-cncl' : '',
        `<div class="fis-name">${esc(s.stop?.name || '')}</div>`, fisTime(s.arr || s.dep, 'an'))).join('')}</div>` : ''}
      ${messagesHtml(det.messages, 2) ? `<div class="fis-msgs">${messagesHtml(det.messages, 2)}</div>` : ''}`;
    setClock(fis);
    updateWr(false);

    // Alle noch kommenden Umstiege (je Teilstrecke nach der aktuellen eine Karte)
    const cards = [];
    for (let n = k + 1; n < ride.legs.length; n++) {
      const prev = data[n - 1];
      const nx = data[n];
      if (!nx?.seg.length || !prev?.seg.length) continue;
      const prevExit = prev.seg[prev.seg.length - 1];
      const arrT = evTime(prevExit.arr) || evTime(prevExit.dep);
      const board = nx.seg[0];
      const dep = board.dep;
      const margin = dep && arrT ? Math.round((evTime(dep) - arrT) / 60000) : null;
      const cls = dep?.cancelled || (margin != null && margin < 2) ? 'bad' : margin != null && margin < 5 ? 'warn' : 'ok';
      cards.push(`
        <div class="card change ${cls}">
          <div class="change-lbl">${ride.legs.length > 2 ? `${n}. ` : ''}Umstieg in ${esc(board.stop?.name || '')}</div>
          <div class="change-main">${lineBadge(nx.det.line)}<span class="change-dir">→ ${esc(nx.det.direction)}</span></div>
          <div class="change-sub">ab ${fmtTime(dep?.planned)} ${delayChip(dep)} ${platformHtml(dep, pfLabel(nx.det.line))}
            ${margin != null ? `<span class="chip ${cls}">${dep?.cancelled ? 'Anschluss fällt aus' : margin < 0 ? 'Anschluss gefährdet' : `${margin} min Umstiegszeit`}</span>` : ''}</div>
        </div>`);
    }
    $('#fis-change').innerHTML = cards.join('');
  }

  async function load() {
    try {
      const k = currentLeg();
      const idx = ride.legs.map((_, n) => n).filter((n) => n >= k); // aktuelle und alle folgenden Teilstrecken
      const res = await Promise.all(idx.map((n) => api.journeyDetails(ride.legs[n].jid)));
      res.forEach((det, m) => { data[idx[m]] = { det, seg: rideSegment(det.stops, ride.legs[idx[m]]) }; });
      if (currentLeg() !== k) { load(); return; } // Teilstrecke wurde gewechselt → nächste laden
      // Fahrt bleibt bis 30 min nach der letzten Ankunft aktiv
      const lastD = data[ride.legs.length - 1];
      if (lastD) {
        const end = lastD.seg[lastD.seg.length - 1];
        ride.until = (evTime(end?.arr) || Date.now()) + 30 * 60000;
        store.set('ride', ride);
      }
      draw();
      updateWr(true);
      setStatus(status, liveStatus(true));
    } catch (e) {
      setStatus(status, esc(e.message), true);
      if (!data.length) fis.innerHTML = `<div class="fis-msg">${esc(e.message)}</div>`;
    }
  }

  load();
  setRefresh(load, 30);
  let n = 0;
  rideTimer = setInterval(() => {
    if (document.hidden) return;
    setClock(fis);
    if (++n % 5 === 0) draw(); // Minuten-Anzeige und Halt-Wechsel alle 5 s neu berechnen
  }, 1000);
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
    ${activeRide() ? '<a class="card ride-banner" href="#/ride"><span class="rb-ico">🚆</span><span><b>Du bist unterwegs</b><small>Anzeige „Nächster Halt“ öffnen</small></span><span class="rb-go">›</span></a>' : ''}
    <div class="status" id="status"></div>
    ${hasFavs ? '' : `
      <div class="card pad">
        <p style="margin-top:0"><b>Noch keine Favoriten.</b></p>
        <p class="hint">Unter <b>Abfahrten</b> oder <b>Verbindung</b> suchen und mit ★ speichern – hier erscheinen sie dann mit Live-Zeiten.</p>
        ${PRESETS.stations.length || PRESETS.routes.length ? '<button class="btn block" id="presets">Standard-Favoriten laden</button>' : ''}
      </div>`}
    ${hasFavs ? `
      <div class="group-bar"><div class="group-tabs" role="tablist" aria-label="Favoriten-Gruppe">
        <button role="tab" data-group="stations" aria-selected="${showSt}">
          ${ICON.board}<span>Stationen</span><span class="count">${favs.stations.length}</span>
        </button>
        <button role="tab" data-group="routes" aria-selected="${!showSt}">
          ${ICON.route}<span>Verbindungen</span><span class="count">${favs.routes.length}</span>
        </button>
      </div></div>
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
    <a class="btn ghost block find-btn" href="#/find">🚆 In welchem Zug sitze ich?</a>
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
          <div class="arch-box"><b>🚆 ÖBB-Fahrplanauskunft</b><span>Echtzeit, Fahrtverlauf, Zugpositionen (HAFAS)</span></div>
          <div class="arch-box"><b>🚃 ÖBB Live</b><span>Wagenreihung & Auslastung</span></div>
        </div>
        <div class="arch-arrow">+</div>
        <div class="arch-row">
          <div class="arch-box"><b>Cloudflare Access</b><span>Anmeldung (nur /me)</span></div>
          <div class="arch-box"><b>Cloudflare KV</b><span>gespeicherte Favoriten</span></div>
        </div>
      </div>
      <ul class="info-list">
        <li><b>Frontend:</b> Progressive Web App aus HTML, CSS und JavaScript ohne Frameworks (ca. 2.850 Zeilen JavaScript und 830 Zeilen CSS, dazu ca. 480 Zeilen Worker-Code).
        Installierbar, Vollbild, Hell-/Dunkelmodus, Favoriten im Browser-Speicher (localStorage).</li>
        <li><b>Hosting:</b> Die App-Dateien liegen auf GitHub (GitHub Pages). Unter der eigenen Domain reicht der Cloudflare Worker sie
        unverändert durch – so gibt es nur eine Quelle, und ein <code>git push</code> aktualisiert beide Adressen.</li>
        <li><b>Proxy (Cloudflare Worker):</b> Browser dürfen fremde Schnittstellen aus Sicherheitsgründen nicht direkt abfragen (CORS).
        Der Worker nimmt Abfragen der App entgegen, lässt nur lesende Fahrplan-Methoden zu (Stationssuche, Abfahrten, Verbindungen,
        Fahrtverlauf, Zugpositionen) und leitet sie an die ÖBB weiter. Fremde Webseiten werden abgewiesen. Außerdem holt er die
        Wagenreihung von ÖBB Live und baut die Vorschau-Karten für geteilte Links.</li>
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
      <h2>Ich fahre mit – Anzeige wie im Zug</h2>
      <p>Vorbild ist die Fahrgastinformation im Railjet und Cityjet: Uhr, rote Linie mit den Halten, grün „Nächster Halt“,
      Echtzeit in Orange und die Plan-Zeit durchgestrichen. Starten lässt sie sich unter <b>Abfahrten</b> (Fahrt antippen → „Ich fahre mit“)
      oder bei einer <b>Verbindung</b> („Ich bin unterwegs“) – dann auch mit Umstieg und Umstiegszeit.</p>
      <ul class="info-list">
        <li><b>Woher die Daten kommen:</b> Die Anzeige im Zug liest ihre Daten aus dem Zug-WLAN (ÖBB Railnet), das nur im Zug erreichbar ist.
        Öffi Live nimmt stattdessen den Fahrtverlauf der ÖBB-Fahrplanauskunft (<code>JourneyDetails</code>) mit Echtzeit – das funktioniert
        überall mit Handy-Netz, auch im Bus und in der Straßenbahn.</li>
        <li><b>Wo bin ich gerade?</b> Die App vergleicht die Uhrzeit mit den Echtzeit-Ankunfts- und Abfahrtszeiten: vor der Abfahrt,
        an einem Halt oder unterwegs zum nächsten. Neu geladen wird alle 30 Sekunden, gerechnet jede Sekunde. Eine Geschwindigkeit gibt es
        daher nicht.</li>
        <li><b>Kurz vor dem Ausstieg</b> vibriert das Handy (wenn die App offen ist). Optional bleibt der Bildschirm an (Wake-Lock-Schnittstelle).</li>
        <li><b>Fahrt teilen:</b> Der Link (<code>/f/…</code>) enthält je Teilstrecke nur Einstieg, Ausstieg, Abfahrtszeit und Linie.
        Beim Öffnen sucht die App die Fahrten über die Abfahrtstafel am Einstiegshalt wieder heraus – gespeichert wird nichts, und es
        wird kein Standort übertragen. Die WhatsApp-Vorschau („Bin unterwegs nach …“) baut der Worker.</li>
      </ul>
    </section>

    <section class="card pad info">
      <h2>Wagenreihung & Auslastung</h2>
      <p>Bei Zügen (Railjet, IC/EC, Nightjet, REX, S-Bahn) zeigt der Knopf <b>„Wagenreihung & Auslastung“</b> den Zug von der Seite:
      Wagennummer, Klasse, Ausstattung und – bei Fernverkehrszügen – wie voll jeder Wagen voraussichtlich ist (grün gering, gelb hoch, rot voll).
      An großen Bahnhöfen steht der Zug an der richtigen Stelle über den Bahnsteig-Sektoren.</p>
      <ul class="info-list">
        <li><b>Woher die Daten kommen:</b> aus derselben Schnittstelle wie die ÖBB-Live-App (<code>live.oebb.at</code>). Abgefragt wird mit
        der echten Zugnummer aus der Fahrplanauskunft (z. B. 4672 statt „S 1“), der Station und dem Datum – der Worker holt die Antwort
        (<code>/api/formation</code>), weil der Browser die ÖBB-Seite nicht direkt abfragen darf (CORS).</li>
        <li><b>Ausstattung</b> ist in der Antwort als Bit-Feld verschlüsselt (z. B. 1 = Fahrrad, 2 = Rollstuhl, 64 = Restaurant, 128 = Ruhezone) –
        die Bedeutungen stammen aus der ÖBB-Live-App.</li>
        <li><b>Auslastung</b> ist eine Prognose der ÖBB und gibt es nur für einen Teil der Züge, meist im Fernverkehr.</li>
      </ul>
    </section>

    <section class="card pad info">
      <h2>In welchem Zug sitze ich?</h2>
      <p>Wer schon im Zug sitzt, muss ihn nicht suchen: Die App nimmt den GPS-Standort des Handys und vergleicht ihn mit den
      Positionen aller Fahrzeuge im Umkreis von 4 km. Ist ein Zug klar am nächsten, wird er als „wahrscheinlich dein Zug“ markiert,
      sonst stehen mehrere zur Auswahl. Ein Tipp startet die Zug-Anzeige ab dem zuletzt passierten Halt – mit Ziel, Umstiegen und Wagenreihung.</p>
      <ul class="info-list">
        <li><b>Woher die Zugpositionen kommen:</b> aus der Fahrplanauskunft (<code>JourneyGeoPos</code>, dieselbe Quelle wie die
        „Zugradar“-Karten). Die ÖBB rechnet die Position aus Fahrplan, Echtzeit und Streckenverlauf – ein echtes GPS des Zuges ist das nicht.</li>
        <li><b>Abstand:</b> Die Entfernung zwischen Handy und Zug wird mit der Haversine-Formel aus den Koordinaten berechnet (Erde als Kugel, Radius 6371 km).</li>
        <li><b>Datenschutz:</b> Der Standort bleibt auf dem Handy – an den Server geht nur ein Rechteck von etwa 8 × 8 km.</li>
      </ul>
    </section>

    <section class="card pad info">
      <h2>Verbindung teilen</h2>
      <p>Jede aufgeklappte Verbindung hat den Knopf <b>„Teilen“</b> – praktisch, wenn man für jemand anderen nachschaut.</p>
      <ul class="info-list">
        <li><b>Als Bild:</b> Die App zeichnet die Verbindung selbst als Bild (HTML-Canvas, ohne fremde Dienste): Zeiten, Dauer, Linien,
        Gleise, Umstiege und Verspätungen zum Zeitpunkt „Stand“. Am Handy öffnet sich das Teilen-Menü (z. B. WhatsApp), am PC landet das Bild
        in der Zwischenablage. Das Bild ist eine <b>Momentaufnahme</b>.</li>
        <li><b>Als Link:</b> Ein kurzer, schlichter Text (Strecke, Tag, Zeiten, Linien) plus Link. Der Link öffnet <b>genau diese Verbindung</b>, hervorgehoben und
        aufgeklappt, und aktualisiert die Verspätungen <b>live</b> – der Empfänger braucht weder Anmeldung noch installierte App.</li>
        <li><b>Kurzlink mit Vorschau-Karte:</b> Der Link sieht so aus: <code>oeffi.schutting.win/v/68oj-68pv-260m2-Bus7</code>. Darin stecken
        nur die Haltestellen-Nummern, die Abfahrtszeit (platzsparend im 36er-Zahlensystem kodiert) und die Linie – gespeichert wird nichts.
        WhatsApp ruft den Link kurz ab, um eine Vorschau zu bauen: Der Worker fragt dabei die Verbindung bei der ÖBB ab und liefert Titel,
        Beschreibung und ein großes Vorschaubild (Open-Graph-Tags). Menschen werden sofort in die App weitergeleitet.</li>
      </ul>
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
        <li>Fahrplan-Abfragen (Haltestellen, Zeiten, Wagenreihung) laufen über den Cloudflare Worker an die ÖBB. Der Worker speichert
        dabei nichts. Cloudflare führt technisch übliche Zugriffsprotokolle (z. B. IP-Adresse) für Betrieb und Sicherheit.</li>
        <li><b>Standort</b> wird nur nach Antippen und Freigabe verwendet: bei „Haltestellen in meiner Nähe“ (Koordinaten für diese eine Suche)
        und bei „In welchem Zug sitze ich?“ (übermittelt wird nur ein Suchbereich von etwa 8 × 8 km, der genaue Abgleich passiert am Handy).
        Gespeichert wird der Standort nicht.</li>
        <li><b>Geteilte Links</b> (<code>/v/…</code>, <code>/f/…</code>) enthalten nur Haltestellen-Nummern, Zeiten und Linien –
        keine Namen und keinen Standort.</li>
        <li>Die Schriftart wird von Google Fonts geladen; dabei wird die IP-Adresse an Google übertragen.</li>
      </ul>
    </section>

    <section class="card pad info">
      <h2>Haftungsausschluss</h2>
      <p>Alle Angaben ohne Gewähr. Öffi Live ist ein <b>privates, nicht-kommerzielles Projekt</b> und steht in keiner Verbindung zur ÖBB
      oder zu Verkehrsverbünden. Die Daten stammen aus öffentlich zugänglichen, aber nicht offiziell für Drittanbieter freigegebenen Schnittstellen
      (ÖBB-Fahrplanauskunft und ÖBB Live) und können jederzeit ausfallen. Zugpositionen und Auslastung sind Schätzungen bzw. Prognosen der ÖBB. Für wichtige Fahrten bitte zusätzlich die offiziellen Kanäle der Verkehrsunternehmen nutzen.</p>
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
