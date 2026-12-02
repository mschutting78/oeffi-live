/**
 * Öffi Live – Cloudflare Worker (Proxy zur ÖBB-Fahrplanauskunft)
 *
 * Aufgabe:
 *  - nimmt vom Browser {svcReqL:[{meth, req}, ...]} entgegen
 *  - lässt nur lesende Abfragen zu (Stationssuche, Abfahrten, Verbindungen)
 *  - ergänzt die Client-Kennung und leitet an die ÖBB-HAFAS-Schnittstelle weiter
 *  - setzt CORS-Header, damit die GitHub-Pages-Seite die Antwort lesen darf
 *
 *  - unter einer eigenen Domain (z. B. oeffi.schutting.win) zusätzlich die App selbst ausliefern:
 *    alle GET-Anfragen außer /api werden 1:1 von GitHub Pages geholt (APP_ORIGIN).
 *    Die App fragt dort /api auf derselben Adresse ab (kein CORS nötig).
 *
 * Einstellungen (Cloudflare → Worker → Settings → Variables):
 *  ALLOWED_ORIGINS  z. B. "https://deinname.github.io,http://localhost:8787"
 *                   (leer oder "*" = alle Seiten dürfen zugreifen).
 *                   Die eigene Adresse des Workers ist immer erlaubt.
 */

const ENDPOINT = 'https://fahrplan.oebb.at/bin/mgate.exe';

// Woher die App-Dateien kommen (GitHub Pages)
const APP_ORIGIN = 'https://mschutting78.github.io/oeffi-live';

const HAFAS_BASE = {
  lang: 'de',
  client: { id: 'OEBB', v: '6030600', type: 'IPH', name: 'oebbPROD-ADHOC' },
  ext: 'OEBB.1',
  ver: '1.45',
  auth: { type: 'AID', aid: 'OWDL4fE4ixNiPBBm' },
};

const ALLOWED_METHODS = new Set([
  'LocMatch',
  'LocGeoPos',
  'StationBoard',
  'TripSearch',
  'JourneyDetails',
]);

const MAX_REQUESTS_PER_CALL = 8;
const MAX_BODY_BYTES = 20000;

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const self = new URL(request.url).origin;
  const allowed = (env.ALLOWED_ORIGINS || '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const headers = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowed.length === 0 || allowed.includes('*')) {
    headers['Access-Control-Allow-Origin'] = '*';
    return { headers, ok: true };
  }
  if (allowed.includes(origin) || origin === self) {
    headers['Access-Control-Allow-Origin'] = origin;
    return { headers, ok: true };
  }
  return { headers, ok: false };
}

// App-Dateien von GitHub Pages holen und unverändert weitergeben
async function serveApp(request, url, env) {
  const path = url.pathname === '/' ? '/' : url.pathname;
  const upstream = await fetch((env.APP_ORIGIN || APP_ORIGIN) + path + url.search, {
    method: request.method,
    headers: { Accept: request.headers.get('Accept') || '*/*' },
    redirect: 'follow',
    cache: 'no-store', // nicht im Cloudflare-Zwischenspeicher ablegen – Updates sollen sofort ankommen
  });
  const headers = new Headers(upstream.headers);
  // GitHub-spezifische Header, die hier nicht passen, entfernen
  ['set-cookie', 'x-github-request-id', 'via', 'x-served-by', 'x-cache', 'x-cache-hits', 'x-timer', 'x-fastly-request-id',
    'expires', 'age'].forEach((h) => headers.delete(h));
  // Browser soll jedes Mal nachfragen (offline übernimmt der Service Worker)
  headers.set('Cache-Control', 'no-cache');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  return new Response(upstream.body, { status: upstream.status, headers });
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

// ---------- Konto-Synchronisierung (/me/…) ----------
// Der Pfad /me ist per Cloudflare Access geschützt. Access prüft die Anmeldung und schickt
// ein signiertes Token (JWT) mit. Der Worker prüft dieses Token selbst nach – so kann niemand
// über die workers.dev-Adresse oder gefälschte Header an fremde Favoriten kommen.
//
// Einstellungen (Worker → Settings → Variables / Bindings):
//  FAVS          KV-Namespace (Binding) für die gespeicherten Favoriten
//  ACCESS_TEAM   z. B. "schutting.cloudflareaccess.com"
//  ACCESS_AUD    "Application Audience (AUD) Tag" der Access-Anwendung
//  SYNC_EMAILS   optional: erlaubte E-Mail-Adressen (kommagetrennt), zusätzliche Sperre

const MAX_SYNC_BYTES = 50000;
let certCache = { keys: null, t: 0 };

async function accessKeys(team, force = false) {
  if (!force && certCache.keys && Date.now() - certCache.t < 3600000) return certCache.keys;
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
  const data = await res.json();
  certCache = { keys: data.keys || [], t: Date.now() };
  return certCache.keys;
}

function b64urlBytes(s) {
  let b = s.replace(/-/g, '+').replace(/_/g, '/');
  while (b.length % 4) b += '=';
  return Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
}

function cookieValue(request, name) {
  const m = (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}

// Liefert die angemeldete E-Mail-Adresse oder null
async function accessEmail(request, env, url) {
  // Nur für lokale Tests (wrangler dev): feste Test-Adresse, nie auf der echten Domain
  if (env.DEV_EMAIL && url.hostname === 'localhost') return env.DEV_EMAIL;
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) return null;
  const token = request.headers.get('Cf-Access-Jwt-Assertion') || cookieValue(request, 'CF_Authorization');
  if (!token) return null;
  try {
    const [h, p, s] = token.split('.');
    if (!h || !p || !s) return null;
    const header = JSON.parse(new TextDecoder().decode(b64urlBytes(h)));
    const payload = JSON.parse(new TextDecoder().decode(b64urlBytes(p)));
    let jwk = (await accessKeys(env.ACCESS_TEAM)).find((k) => k.kid === header.kid);
    if (!jwk) jwk = (await accessKeys(env.ACCESS_TEAM, true)).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(s), new TextEncoder().encode(`${h}.${p}`));
    if (!valid) return null;
    const now = Date.now() / 1000;
    if (!payload.exp || payload.exp < now) return null;
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!aud.includes(env.ACCESS_AUD)) return null;
    if (payload.iss && payload.iss !== `https://${env.ACCESS_TEAM}`) return null;
    const email = String(payload.email || '').toLowerCase();
    if (!email) return null;
    if (env.SYNC_EMAILS) {
      const allowed = env.SYNC_EMAILS.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
      if (!allowed.includes(email)) return null;
    }
    return email;
  } catch {
    return null;
  }
}

async function handleMe(request, env, url) {
  const noStore = { 'Cache-Control': 'no-store' };
  const email = await accessEmail(request, env, url);
  if (!email) return json({ err: 'NOT_LOGGED_IN' }, 401, noStore);

  // Nach der Anmeldung zurück in die App
  if (url.pathname === '/me/login' && request.method === 'GET') {
    return new Response(null, { status: 302, headers: { Location: `${url.origin}/#/sync`, ...noStore } });
  }

  if (url.pathname === '/me/favs') {
    if (!env.FAVS) return json({ err: 'SYNC_NOT_CONFIGURED' }, 503, noStore);
    const key = `favs:${email}`;
    if (request.method === 'GET') {
      const data = await env.FAVS.get(key, 'json');
      return json({ email, data: data || null }, 200, noStore);
    }
    if (request.method === 'PUT') {
      const text = await request.text();
      if (text.length > MAX_SYNC_BYTES) return json({ err: 'TOO_LARGE' }, 413, noStore);
      let body;
      try { body = JSON.parse(text); } catch { return json({ err: 'BAD_JSON' }, 400, noStore); }
      const favs = body?.favs;
      if (!favs || !Array.isArray(favs.stations) || !Array.isArray(favs.routes)) {
        return json({ err: 'BAD_REQUEST' }, 400, noStore);
      }
      const updated = Date.now();
      const routeState = body.routeState && typeof body.routeState === 'object' ? body.routeState : {};
      await env.FAVS.put(key, JSON.stringify({ favs, routeState, updated }));
      return json({ ok: true, email, updated }, 200, noStore);
    }
  }
  return json({ err: 'NOT_FOUND' }, 404, noStore);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: cors.ok ? 204 : 403, headers: cors.headers });
    }

    const onWorkersDev = url.hostname.endsWith('.workers.dev');

    // workers.dev-Adresse: nur Statusmeldung (wie bisher)
    if (onWorkersDev && url.pathname === '/' && request.method === 'GET') {
      return json({ ok: true, service: 'oeffi-live-proxy' }, 200, cors.headers);
    }

    // Konto-Synchronisierung – nur auf der eigenen Domain (dort steht Cloudflare Access davor)
    if (url.pathname === '/me' || url.pathname.startsWith('/me/')) {
      if (onWorkersDev) return json({ err: 'NOT_FOUND' }, 404, {});
      return handleMe(request, env, url);
    }

    // Eigene Domain: App-Dateien ausliefern
    if (!onWorkersDev && url.pathname !== '/api' && (request.method === 'GET' || request.method === 'HEAD')) {
      return serveApp(request, url, env);
    }

    if (url.pathname !== '/api' || request.method !== 'POST') {
      return json({ err: 'NOT_FOUND' }, 404, cors.headers);
    }
    if (!cors.ok) {
      return json({ err: 'ORIGIN_NOT_ALLOWED' }, 403, cors.headers);
    }

    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) {
      return json({ err: 'TOO_LARGE' }, 413, cors.headers);
    }

    let input;
    try {
      input = JSON.parse(text);
    } catch {
      return json({ err: 'BAD_JSON' }, 400, cors.headers);
    }

    const list = Array.isArray(input?.svcReqL) ? input.svcReqL : null;
    if (!list || list.length === 0 || list.length > MAX_REQUESTS_PER_CALL) {
      return json({ err: 'BAD_REQUEST' }, 400, cors.headers);
    }
    const svcReqL = [];
    for (const item of list) {
      if (!item || !ALLOWED_METHODS.has(item.meth) || typeof item.req !== 'object') {
        return json({ err: 'METHOD_NOT_ALLOWED' }, 400, cors.headers);
      }
      svcReqL.push({ meth: item.meth, req: item.req, ...(item.cfg ? { cfg: item.cfg } : {}) });
    }

    let upstream;
    try {
      upstream = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'oeffi-live-proxy',
        },
        body: JSON.stringify({ ...HAFAS_BASE, svcReqL }),
      });
    } catch (e) {
      return json({ err: 'UPSTREAM_UNREACHABLE' }, 502, cors.headers);
    }

    if (!upstream.ok) {
      return json({ err: 'UPSTREAM_' + upstream.status }, 502, cors.headers);
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...cors.headers,
      },
    });
  },
};
