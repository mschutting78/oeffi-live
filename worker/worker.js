/**
 * Öffi Live – Cloudflare Worker (Proxy zur ÖBB-Fahrplanauskunft)
 *
 * Aufgabe:
 *  - nimmt vom Browser {svcReqL:[{meth, req}, ...]} entgegen
 *  - lässt nur lesende Abfragen zu (Stationssuche, Abfahrten, Verbindungen)
 *  - ergänzt die Client-Kennung und leitet an die ÖBB-HAFAS-Schnittstelle weiter
 *  - setzt CORS-Header, damit die GitHub-Pages-Seite die Antwort lesen darf
 *
 * Einstellungen (Cloudflare → Worker → Settings → Variables):
 *  ALLOWED_ORIGINS  z. B. "https://deinname.github.io,http://localhost:8787"
 *                   (leer oder "*" = alle Seiten dürfen zugreifen)
 */

const ENDPOINT = 'https://fahrplan.oebb.at/bin/mgate.exe';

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
  if (allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    return { headers, ok: true };
  }
  return { headers, ok: false };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: cors.ok ? 204 : 403, headers: cors.headers });
    }

    if (url.pathname === '/' && request.method === 'GET') {
      return json({ ok: true, service: 'oeffi-live-proxy' }, 200, cors.headers);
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
