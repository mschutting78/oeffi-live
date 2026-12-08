// Datenschicht: Anfragen an den Proxy und Umwandlung der HAFAS-Antworten in einfache Objekte.
import { API_URL } from './config.js';

const TZ = 'Europe/Vienna';

const ERROR_TEXTS = {
  H890: 'Keine Verbindung gefunden.',
  H891: 'Keine Verbindung gefunden.',
  H892: 'Anfrage zu komplex – bitte Start/Ziel genauer wählen.',
  H895: 'Start und Ziel liegen zu nahe beieinander.',
  H899: 'Keine Verbindung gefunden.',
  H9220: 'Keine Haltestelle in der Nähe gefunden.',
  H9240: 'Keine Verbindung gefunden.',
  H9360: 'Datum liegt außerhalb des Fahrplans.',
  H9380: 'Start und Ziel sind identisch oder liegen zu nahe beieinander.',
  LOCATION: 'Haltestelle unbekannt.',
  SQ005: 'Keine Fahrten gefunden.',
  PROBLEMS: 'Die Fahrplanauskunft meldet ein Problem.',
};

// ---------- Zeit-Hilfen (immer österreichische Zeit) ----------

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function parts(d) {
  return Object.fromEntries(partsFmt.formatToParts(d).map((p) => [p.type, p.value]));
}

export function viennaParts(d = new Date()) {
  const p = parts(d);
  return { date: `${p.year}${p.month}${p.day}`, time: `${p.hour}${p.minute}${p.second}` };
}

function viennaOffsetMin(utcMs) {
  const p = parts(new Date(utcMs));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - utcMs) / 60000);
}

// HAFAS: date "YYYYMMDD", time "HHMMSS" oder "DDHHMMSS" (Folgetag), TZOffset in Minuten
export function parseHafasTime(date, t, tzOffset) {
  if (!date || !t) return null;
  let dayOffset = 0;
  if (t.length > 6) {
    dayOffset = parseInt(t.slice(0, -6), 10) || 0;
    t = t.slice(-6);
  }
  const local = Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8) + dayOffset,
    +t.slice(0, 2), +t.slice(2, 4), +t.slice(4, 6));
  const off = typeof tzOffset === 'number' ? tzOffset : viennaOffsetMin(local - 3600000);
  return new Date(local - off * 60000);
}

function parseDuration(s) {
  if (!s) return null;
  let days = 0;
  if (s.length > 6) { days = parseInt(s.slice(0, -6), 10) || 0; s = s.slice(-6); }
  return days * 1440 + parseInt(s.slice(0, 2), 10) * 60 + parseInt(s.slice(2, 4), 10);
}

// ---------- Anfrage ----------

async function call(svcReqL) {
  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ svcReqL }),
    });
  } catch {
    throw new Error('Keine Verbindung zum Server. Internet prüfen.');
  }
  if (!res.ok) throw new Error(`Server-Fehler (${res.status}).`);
  const data = await res.json();
  if (data.err && data.err !== 'OK') {
    throw new Error(ERROR_TEXTS[data.err] || 'Die Fahrplanauskunft ist gerade nicht erreichbar.');
  }
  return (data.svcResL || []).map((r) => {
    if (r.err && r.err !== 'OK') {
      const e = new Error(ERROR_TEXTS[r.err] || r.errTxt || `Fehler ${r.err}`);
      e.code = r.err;
      return { error: e };
    }
    return r.res || {};
  });
}

function unwrap(res) {
  if (res.error) throw res.error;
  return res;
}

// ---------- Umwandlung ----------

function parseLocation(l) {
  if (!l) return null;
  return {
    // kurze, stabile Kennung (die lange lid enthält wechselnde Zusatzinfos)
    lid: l.extId ? `A=1@O=${l.name}@L=${l.extId}@` : l.lid,
    id: l.extId,
    name: l.name,
    lat: l.crd ? l.crd.y / 1e6 : null,
    lon: l.crd ? l.crd.x / 1e6 : null,
    distance: typeof l.dist === 'number' ? l.dist : null,
  };
}

export function lineType(cls, cat) {
  if (cat === 'SEV') return 'sev';
  if (cls & 512) return 'tram';
  if (cls & 256) return 'subway';
  // ÖBB-Produktklassen: 1/2/4 Fernverkehr, 8/16/4096 Regional, 32 S-Bahn, 64 Bus,
  // 128 Schiff, 256 U-Bahn, 512 Straßenbahn, 1024/2048 Rufbus/Anrufsammeltaxi
  if (cls & 32) return 'sbahn';
  if (cls & (64 | 1024 | 2048)) return 'bus';
  if (cls & 128) return 'ship';
  if (cls & (1 | 2 | 4)) return 'longdistance';
  if (cls & (8 | 16 | 4096)) return 'regional';
  return 'other';
}

function parseProduct(p) {
  if (!p) return { name: '?', type: 'other' };
  const cat = (p.prodCtx?.catOutS || '').trim();
  return {
    name: (p.nameS || p.name || cat || '?').trim(),
    longName: (p.prodCtx?.catOutL || '').trim(),
    type: lineType(p.cls || 0, cat),
    num: /^\d+$/.test(p.prodCtx?.num || '') ? p.prodCtx.num : null, // echte Zugnummer (für die Wagenreihung)
  };
}

function platformText(p) {
  if (!p) return null;
  return typeof p === 'string' ? p : p.txt || null;
}

function platformBase(p) {
  const m = String(p).match(/^\d+/);
  return m ? m[0] : String(p).trim();
}

function stripHtml(s) {
  return (s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
}

function collectMessages(msgLists, common) {
  const seen = new Set();
  const out = [];
  for (const list of msgLists) {
    for (const m of list || []) {
      if (m.type !== 'HIM') continue;
      const h = common.himL?.[m.himX];
      if (!h) continue;
      const head = stripHtml(h.head);
      const key = h.hid || head;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ head, text: stripHtml(h.text) });
    }
  }
  return out;
}

function delayMin(planned, realtime) {
  if (!planned || !realtime) return null;
  return Math.round((realtime - planned) / 60000);
}

// Ereignis an einer Haltestelle (Abfahrt "d" oder Ankunft "a")
function parseEvent(s, date, kind) {
  if (!s) return null;
  const tz = s[kind + 'TZOffset'];
  const planned = parseHafasTime(date, s[kind + 'TimeS'], tz);
  const realtime = parseHafasTime(date, s[kind + 'TimeR'], tz);
  const platS = platformText(s[kind + 'PltfS'] ?? s[kind + 'PlatfS']);
  const platR = platformText(s[kind + 'PltfR'] ?? s[kind + 'PlatfR']);
  if (!planned && !realtime) return null;
  return {
    planned,
    realtime,
    delay: delayMin(planned, realtime),
    platform: platR || platS,
    // nur echter Gleiswechsel zählt (z. B. 3 → 5), nicht Sektor-Änderungen (2A-B → 2A-C)
    platformChanged: !!(platR && platS && platformBase(platR) !== platformBase(platS)),
    cancelled: !!s[kind + 'Cncl'],
  };
}

function parseStop(s, date, common) {
  return {
    stop: parseLocation(common.locL?.[s.locX]),
    arr: parseEvent(s, date, 'a'),
    dep: parseEvent(s, date, 'd'),
  };
}

function parseBoard(res, type) {
  const c = res.common || {};
  const kind = type === 'ARR' ? 'a' : 'd';
  return (res.jnyL || [])
    .map((j) => {
      const s = j.stbStop || {};
      const ev = parseEvent(s, j.date, kind) || {};
      return {
        id: j.jid,
        stopIdx: s.idx ?? null, // Position dieser Haltestelle im Fahrtverlauf
        line: parseProduct(c.prodL?.[s[kind + 'ProdX'] ?? j.prodX]),
        direction: j.dirTxt,
        ...ev,
        cancelled: !!(ev.cancelled || j.isCncl),
        messages: collectMessages([j.msgL, s.msgL], c),
      };
    })
    .filter((d) => d.planned || d.realtime)
    .sort((a, b) => (a.planned || a.realtime) - (b.planned || b.realtime));
}

function parseSection(sec, date, c) {
  const from = parseStop(sec.dep || {}, date, c);
  const to = parseStop(sec.arr || {}, date, c);
  if (sec.type === 'JNY') {
    const j = sec.jny || {};
    const stops = (j.stopL || []).map((s) => parseStop(s, date, c));
    return {
      type: 'ride',
      jid: j.jid || null,
      line: parseProduct(c.prodL?.[j.prodX]),
      direction: j.dirTxt,
      from, to,
      stops: stops.slice(1, -1),
      cancelled: !!(j.isCncl || from.dep?.cancelled || to.arr?.cancelled),
      messages: collectMessages([j.msgL, sec.msgL], c),
    };
  }
  return {
    type: sec.type === 'TRSF' ? 'transfer' : 'walk',
    from, to,
    duration: parseDuration(sec.gis?.durS),
    distance: sec.gis?.dist ?? null,
  };
}

function parseConnection(con, c) {
  const legs = (con.secL || []).map((s) => parseSection(s, con.date, c));
  const rides = legs.filter((l) => l.type === 'ride');
  return {
    id: con.cid,
    from: parseStop(con.dep || {}, con.date, c),
    to: parseStop(con.arr || {}, con.date, c),
    duration: parseDuration(con.durR || con.dur),
    changes: con.chg ?? Math.max(0, rides.length - 1),
    legs,
    cancelled: rides.some((r) => r.cancelled),
    messages: collectMessages([con.msgL], c),
  };
}

// ---------- öffentliche Funktionen ----------

// Fahrtverlauf einer Fahrt (alle Haltestellen mit Echtzeit)
export async function journeyStops(jid) {
  const [res] = await call([{ meth: 'JourneyDetails', req: { jid, getPolyline: false } }]);
  const r = unwrap(res);
  const c = r.common || {};
  const j = r.journey || {};
  return (j.stopL || []).map((s) => ({ idx: s.idx, ...parseStop(s, j.date, c) }));
}

// Fahrt mit Linie und Richtung (für den Mitfahr-Modus „Ich fahre mit“)
export async function journeyDetails(jid) {
  const [res] = await call([{ meth: 'JourneyDetails', req: { jid, getPolyline: false } }]);
  const r = unwrap(res);
  const c = r.common || {};
  const j = r.journey || {};
  const stops = (j.stopL || []).map((s) => ({ idx: s.idx, ...parseStop(s, j.date, c) }));
  const prodX = j.prodX ?? (j.stopL || []).find((s) => s.dProdX != null)?.dProdX;
  return {
    line: parseProduct(c.prodL?.[prodX] || c.prodL?.[0]),
    direction: j.dirTxt || stops[stops.length - 1]?.stop?.name || '',
    messages: collectMessages([j.msgL], c),
    stops,
  };
}

// ---------- Fahrzeuge in der Nähe (berechnete Live-Positionen, für „In welchem Zug sitze ich?“) ----------
const distM = (aLat, aLon, bLat, bLon) => {
  const R = 6371000;
  const dLat = (bLat - aLat) * Math.PI / 180;
  const dLon = (bLon - aLon) * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * Math.PI / 180) * Math.cos(bLat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
export async function vehiclesNear(lat, lon, radius = 4000) {
  const dLat = radius / 111320;
  const dLon = radius / (111320 * Math.cos(lat * Math.PI / 180));
  const [res] = await call([{
    meth: 'JourneyGeoPos',
    req: {
      rect: {
        llCrd: { x: Math.round((lon - dLon) * 1e6), y: Math.round((lat - dLat) * 1e6) },
        urCrd: { x: Math.round((lon + dLon) * 1e6), y: Math.round((lat + dLat) * 1e6) },
      },
      perSize: 5000, perStep: 5000, onlyRT: false, trainPosMode: 'CALC', maxJny: 150,
    },
  }]);
  const r = unwrap(res);
  const c = r.common || {};
  const name = (x) => (x != null && x >= 0 ? c.locL?.[x]?.name : '') || '';
  return (r.jnyL || []).filter((j) => j.pos && j.jid).map((j) => {
    const vLat = j.pos.y / 1e6;
    const vLon = j.pos.x / 1e6;
    return {
      jid: j.jid,
      line: parseProduct(c.prodL?.[j.prodX]),
      direction: j.dirTxt || '',
      lat: vLat,
      lon: vLon,
      distance: Math.round(distM(lat, lon, vLat, vLon)),
      from: name(j.ani?.fLocX?.[0]), // zuletzt passierter Halt
      to: name(j.ani?.tLocX?.[0]), // nächster Halt
    };
  }).sort((a, b) => a.distance - b.distance);
}

// ---------- Wagenreihung & Auslastung (ÖBB Live, über den Worker: /api/formation) ----------
// Bits im Feld "features" eines Wagens (aus der ÖBB-Live-App entnommen)
const WAGON_FEATURES = [
  [2, 'wheelchair', 'Rollstuhlplatz'],
  [64, 'restaurant', 'Bordrestaurant'],
  [1024, 'snack', 'Snackzone'],
  [256, 'lowfloor', 'Niederflur'],
  [1, 'bike', 'Fahrradplätze'],
  [48, 'family', 'Familienzone'],
  [128, 'quiet', 'Ruhezone'],
  [8, 'info', 'Info-Point'],
];
export async function formation(trainNr, stationId, when) {
  const q = new URLSearchParams({ nr: trainNr, station: stationId, date: viennaParts(when).date });
  let res;
  try {
    res = await fetch(`${API_URL}/formation?${q}`);
  } catch {
    throw new Error('Keine Verbindung zum Server. Internet prüfen.');
  }
  if (res.status === 404) return null; // für diesen Zug gibt es keine Wagenreihung
  if (!res.ok) throw new Error(`Wagenreihung gerade nicht verfügbar (${res.status}).`);
  const d = await res.json();
  if (!d?.train?.wagons?.length) return null;
  const tt = d.timeTableInfo || {};
  const showLoad = !!d.train.displayLoadInfo;
  const wagons = d.train.wagons.map((w) => {
    const kind = w.kind || 0;
    const loco = (kind & 256) !== 0;
    const car = (kind & 117440512) !== 0; // Autotransportwagen
    const f = w.features || 0;
    const feats = WAGON_FEATURES.filter(([bit]) => (f & bit) !== 0).map(([, key, label]) => ({ key, label }));
    if (w.capacityBicycle > 0 && !feats.some((x) => x.key === 'bike')) feats.push({ key: 'bike', label: 'Fahrradplätze' });
    if (w.capacityWheelChair > 0 && !feats.some((x) => x.key === 'wheelchair')) feats.push({ key: 'wheelchair', label: 'Rollstuhlplatz' });
    if (w.capacityCouchette > 0) feats.push({ key: 'couchette', label: 'Liegewagen' });
    if (w.capacitySleeper > 0) feats.push({ key: 'sleeper', label: 'Schlafwagen' });
    return {
      nr: w.ranking || null,
      loco,
      car,
      cab: (kind & 1) !== 0 || (kind & 32) !== 0 || (kind & 64) !== 0, // Wagen mit Führerstand
      length: +w.lengthOverBuffers || 26,
      business: w.capacityBusinessClass > 0,
      first: w.capacityFirstClass > 0,
      second: w.capacitySecondClass > 0,
      seats: (w.capacityBusinessClass || 0) + (w.capacityFirstClass || 0) + (w.capacitySecondClass || 0),
      closed: (f & 512) !== 0,
      load: showLoad && !loco && !car && w.numPassengerIcons > 0 ? w.numPassengerIcons : null, // 1 gering · 2 hoch · 3 voll
      dest: w.destinationName || '',
      feats,
    };
  });
  const p = d.platform;
  return {
    trainName: tt.renderedTrainName || '',
    station: tt.stationName || '',
    platform: tt.platform || '',
    sector: tt.sector || '',
    showLoad,
    wagons,
    // Bahnsteig mit Sektoren (nur an größeren Bahnhöfen)
    platformInfo: p?.sectors?.length ? {
      length: +p.length || 0,
      sectors: p.sectors.map((s) => ({ name: s.name, length: +s.length || 0 })),
      stop: p.stoppingPoint ? { distance: +p.stoppingPoint.distance || 0, position: p.stoppingPoint.position, direction: p.stoppingPoint.direction } : null,
    } : null,
  };
}

export async function searchStations(query) {
  const [res] = await call([{
    meth: 'LocMatch',
    req: { input: { loc: { type: 'S', name: query + '?' }, maxLoc: 8, field: 'S' } },
  }]);
  return (unwrap(res).match?.locL || []).map(parseLocation);
}

export async function nearbyStations(lat, lon) {
  const [res] = await call([{
    meth: 'LocGeoPos',
    req: {
      ring: { cCrd: { x: Math.round(lon * 1e6), y: Math.round(lat * 1e6) }, maxDist: 2000 },
      getPOIs: false, getStops: true, maxLoc: 12,
    },
  }]);
  return (unwrap(res).locL || []).map(parseLocation);
}

function boardRequest(lid, type, when, duration, max) {
  const { date, time } = viennaParts(when);
  return {
    meth: 'StationBoard',
    req: { type, date, time, stbLoc: { type: 'S', lid }, dur: duration, maxJny: max },
  };
}

export async function departures(lid, { type = 'DEP', when = new Date(), duration = 120, max = 40 } = {}) {
  const [res] = await call([boardRequest(lid, type, when, duration, max)]);
  return parseBoard(unwrap(res), type);
}

// Mehrere Tafeln in einer Anfrage (für Favoriten). Ergebnis: Array mit {items} oder {error}
export async function departuresMulti(lids, { max = 4, duration = 90 } = {}) {
  const out = [];
  for (let i = 0; i < lids.length; i += 8) {
    const chunk = lids.slice(i, i + 8);
    const results = await call(chunk.map((lid) => boardRequest(lid, 'DEP', new Date(), duration, max)));
    results.forEach((r) => out.push(r.error ? { error: r.error } : { items: parseBoard(r, 'DEP').slice(0, max) }));
  }
  return out;
}

function parseTrips(res) {
  const r = unwrap(res);
  const c = r.common || {};
  return {
    journeys: (r.outConL || []).map((con) => parseConnection(con, c)),
    later: r.outCtxScrF || null,
    earlier: r.outCtxScrB || null,
  };
}

// Nächste Verbindungen für mehrere Strecken (Favoriten). Ergebnis: Array mit {journeys} oder {error}
export async function journeysMulti(routes, { results = 2 } = {}) {
  const out = [];
  const { date, time } = viennaParts(new Date());
  for (let i = 0; i < routes.length; i += 8) {
    const chunk = routes.slice(i, i + 8);
    const reqs = chunk.map((r) => ({
      meth: 'TripSearch',
      req: {
        depLocL: [{ type: 'S', lid: r.from.lid }], arrLocL: [{ type: 'S', lid: r.to.lid }],
        numF: results, getPasslist: false, getPolyline: false, outFrwd: true, outDate: date, outTime: time,
      },
    }));
    const results_ = await call(reqs);
    results_.forEach((r) => {
      try { out.push(parseTrips(r)); } catch (e) { out.push({ error: e }); }
    });
  }
  return out;
}

export async function journeys(fromLid, toLid, { when = new Date(), arrival = false, results = 5, ctx = null } = {}) {
  const req = {
    depLocL: [{ type: 'S', lid: fromLid }],
    arrLocL: [{ type: 'S', lid: toLid }],
    numF: results,
    getPasslist: true,
    getPolyline: false,
    outFrwd: !arrival,
  };
  if (ctx) {
    req.ctxScr = ctx;
  } else {
    const { date, time } = viennaParts(when);
    req.outDate = date;
    req.outTime = time;
  }
  const [res] = await call([{ meth: 'TripSearch', req }]);
  return parseTrips(res);
}
