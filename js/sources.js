// Live public data sources. All are ArcGIS REST services queried for the map box on screen.
import { classifyBLMArea, classifyUtahLand, classifyIdahoLand } from './rules.js';

const FS = 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer';
const BLM = 'https://gis.blm.gov/arcgis/rest/services/transportation/BLM_Natl_GTLF_Public_Display/MapServer';
const UT_TRAILS = 'https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/TrailsAndPathways/FeatureServer/0';
const UT_ROADS = 'https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/UtahRoads/FeatureServer/0';

export const STATE_BOX = {
  UT: [-114.1, 36.9, -109.0, 42.1],
  ID: [-117.3, 41.9, -111.0, 49.1],
};

// Route sources. `box` limits a source to one state; `minZoom` keeps dense layers from loading too far out.
export const SOURCES = [
  { id: 'fs-trails', agency: 'USFS', kind: 'Trail', url: `${FS}/2/query`, group: 'usfs' },
  { id: 'fs-roads', agency: 'USFS', kind: 'Road', url: `${FS}/1/query`, group: 'usfs' },
  { id: 'blm-roads', agency: 'BLM', kind: 'Road', url: `${BLM}/0/query`, group: 'blm' },
  { id: 'blm-roads-ltd', agency: 'BLM', kind: 'Road', url: `${BLM}/1/query`, group: 'blm' },
  { id: 'blm-trails', agency: 'BLM', kind: 'Trail', url: `${BLM}/2/query`, group: 'blm' },
  { id: 'blm-trails-ltd', agency: 'BLM', kind: 'Trail', url: `${BLM}/3/query`, group: 'blm' },
  {
    id: 'ut-trails', agency: 'UT-TRAIL', kind: 'Trail', url: `${UT_TRAILS}/query`, group: 'state', box: STATE_BOX.UT,
    where: "MotorizedAllowed = 'Yes'",
    fields: 'OBJECTID,PrimaryName,ID,DesignatedUses,SurfaceType,CartoCode,OtherRestrictions,OwnerSteward,County,RecreationArea,SystemName,Comments',
  },
  {
    id: 'ut-roads', agency: 'UT-ROAD', kind: 'Road', url: `${UT_ROADS}/query`, group: 'state', box: STATE_BOX.UT, minZoom: 12,
    where: "(STATUS IS NULL OR STATUS <> 'Retired') AND (DOT_CLASS = 'D' OR (DOT_CLASS = 'B' AND DOT_SRFTYP IN ('D','I','N')) OR CARTOCODE = '16')",
    fields: 'OBJECTID,FULLNAME,NAME,CARTOCODE,ACCESSCODE,DOT_CLASS,DOT_SRFTYP,COUNTY_L,SPEED_LMT',
  },
];

// Area polygons. BLM publishes OHV areas per state; `box` = rough state extent so we only ask
// the services that cover the screen. Land-ownership layers are used to judge unofficial tracks.
// `esri: true` = service only answers in Esri JSON (converted to GeoJSON below).
export const AREA_SOURCES = [
  { id: 'blm-co', state: 'CO', url: 'https://gis.blm.gov/coarcgis/rest/services/transportation/BLM_CO_TMAP/MapServer/0', box: [-109.1, 36.9, -102.0, 41.1], classify: classifyBLMArea, decode: true },
  { id: 'blm-ut', state: 'UT', url: 'https://gis.blm.gov/utarcgis/rest/services/Transportation/BLM_UT_OHV/MapServer/0', box: STATE_BOX.UT, classify: classifyBLMArea, decode: true },
  { id: 'blm-az', state: 'AZ', url: 'https://gis.blm.gov/azarcgis/rest/services/transportation/BLM_AZ_TMAP/MapServer/2', box: [-114.9, 31.3, -109.0, 37.1], classify: classifyBLMArea, decode: true },
  { id: 'blm-ca', state: 'CA', url: 'https://gis.blm.gov/caarcgis/rest/services/transportation/BLM_CA_OHV/MapServer/0', box: [-124.5, 32.5, -114.0, 42.1], classify: classifyBLMArea, decode: true },
  { id: 'blm-or', state: 'OR/WA', url: 'https://gis.blm.gov/orarcgis/rest/services/Special_Management_Area/BLM_OR_OHV_Designation_Publication/MapServer/0', box: [-124.8, 41.9, -116.4, 49.1], classify: classifyBLMArea, decode: true },
  { id: 'fs-land', state: 'USFS', url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_BasicOwnership_01/MapServer/0', where: "ownerclassification = 'USDA FOREST SERVICE'", classify: () => 'fs' },
  {
    id: 'ut-land', state: 'UT', url: 'https://gis.trustlands.utah.gov/mapping/rest/services/Land_Ownership/FeatureServer/0', box: STATE_BOX.UT, esri: true,
    where: "owner IN ('Private','Tribal') OR agency IN ('SITLA','NPS','DOD','DOE','USFWS') OR admin IN ('USP','UDWR')",
    classify: classifyUtahLand,
  },
  {
    id: 'id-land', state: 'ID', url: 'https://gis.itd.idaho.gov/arcgisprod/rest/services/ArcGISOnline/AdminBoundaryLayers/MapServer/4', box: STATE_BOX.ID,
    where: "MGMT_AGNCY IN ('STATE','STATEFG','STATEPR','NPS','MIL','DOE','IR','NWR')",
    classify: classifyIdahoLand,
  },
];

// Idaho Fish & Game units where the motorized big-game hunting rule applies (Aug 30 – Dec 1).
export const HUNT_SOURCE = {
  id: 'id-hunt', url: 'https://services.arcgis.com/FjJI5xHF2dUPVrgK/ArcGIS/rest/services/GMUsWithMotorizedHuntingRules/FeatureServer/0',
  box: STATE_BOX.ID, esri: true,
};

export const overlaps = (b, box) => !box || !(box[2] < b.west || box[0] > b.east || box[3] < b.south || box[1] > b.north);

// ---------- Esri JSON -> GeoJSON (for services without GeoJSON output) ----------
const ringArea = (r) => r.reduce((s, [x1, y1], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + (x2 - x1) * (y2 + y1); }, 0);
function ringContains(ring, [x, y]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// Esri polygons list rings flat: clockwise = outer, counter-clockwise = hole.
export function esriToGeoJSON(g) {
  if (!g) return null;
  if (g.paths) return { type: 'MultiLineString', coordinates: g.paths };
  if (!g.rings) return null;
  const outers = [];
  const holes = [];
  for (const r of g.rings) (ringArea(r) > 0 ? outers : holes).push(r); // positive sum = clockwise
  const polys = outers.map((o) => [o]);
  for (const h of holes) {
    const owner = polys.find((p) => ringContains(p[0], h[0]));
    if (owner) owner.push(h);
    else polys.push([h.slice().reverse()]);
  }
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}

async function queryFeatures(src, bounds, zoom, signal, where = src.where) {
  const params = queryParams(bounds, zoom, where || '1=1');
  if (src.fields) params.set('outFields', src.fields);
  if (src.esri) params.set('f', 'json');
  const res = await fetch(`${src.url.replace(/\/query$/, '')}/query?${params}`, { signal }).then((r) => r.json());
  if (res.error) throw new Error(res.error.message || 'query failed');
  if (!src.esri) return { features: res.features || [], truncated: res.exceededTransferLimit || res.properties?.exceededTransferLimit };
  return {
    truncated: res.exceededTransferLimit,
    features: (res.features || []).map((f) => ({ type: 'Feature', properties: f.attributes, geometry: esriToGeoJSON(f.geometry) })),
  };
}

function queryParams(bounds, zoom, where = '1=1') {
  const { west, south, east, north } = bounds;
  // Simplify shapes to about one screen pixel so big areas stay fast.
  const offset = 360 / (256 * 2 ** zoom);
  return new URLSearchParams({
    where,
    geometry: `${west},${south},${east},${north}`,
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: '*',
    outSR: '4326',
    returnGeometry: 'true',
    maxAllowableOffset: offset.toFixed(7),
    resultRecordCount: '2000',
    f: 'geojson',
  });
}

// ArcGIS returns coded values as raw codes; read each layer's domains once to decode them.
const domainCache = new Map();
async function domains(layerUrl, signal) {
  if (!domainCache.has(layerUrl)) {
    domainCache.set(layerUrl, fetch(`${layerUrl}?f=json`, { signal })
      .then((r) => r.json())
      .then((info) => {
        const map = {};
        for (const f of info.fields || []) {
          if (f.domain?.codedValues) map[f.name] = Object.fromEntries(f.domain.codedValues.map((c) => [String(c.code), c.name]));
        }
        return map;
      })
      .catch(() => { domainCache.delete(layerUrl); return {}; }));
  }
  return domainCache.get(layerUrl);
}

function bboxOf(geom) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c) => {
    if (typeof c[0] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); }
    else c.forEach(walk);
  };
  walk(geom.coordinates);
  return [w, s, e, n];
}

function areaName(src, p, kind) {
  if (src.id === 'fs-land') return p.forestname || 'National Forest';
  if (src.id === 'ut-land' || src.id === 'id-land') {
    const who = { private: 'Private land', tribal: 'Tribal land', trustUT: 'Utah trust land', endowID: 'Idaho endowment land', park: 'Park', designated: 'Wildlife / refuge land', closed: 'Military / DOE land' }[kind];
    return p.label_state || p.label_federal || who;
  }
  return p.OHV_AREA_NM || p.LUP_NM || 'BLM OHV area';
}

export async function fetchAreas(bounds, zoom, signal) {
  const active = AREA_SOURCES.filter((s) => overlaps(bounds, s.box));
  const results = await Promise.allSettled(active.map(async (src) => {
    const [res, dom] = await Promise.all([
      queryFeatures(src, bounds, zoom, signal),
      src.decode ? domains(src.url, signal) : {},
    ]);
    return res.features.filter((f) => f.geometry).map((f) => {
      const p = { ...f.properties };
      for (const [field, codes] of Object.entries(dom)) if (p[field] != null && codes[String(p[field])]) p[field] = codes[String(p[field])];
      const kind = src.classify(p);
      if (!kind) return null;
      return {
        key: `${src.id}:${p.OBJECTID ?? p.objectid}`,
        kind,
        source: src,
        name: areaName(src, p, kind),
        props: p,
        geometry: f.geometry,
        bbox: bboxOf(f.geometry),
      };
    }).filter(Boolean);
  }));
  const failed = results.filter((r) => r.status === 'rejected' && r.reason?.name !== 'AbortError').length;
  return { areas: results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])), failed };
}

// ---------- dispersed camping ----------
// BLM + National Forest land (from BLM's national Surface Management Agency map), and known
// Forest Service dispersed camping spots (Recreation Opportunities).
const SMA = { id: 'sma', url: 'https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_LimitedScale/MapServer/1', where: "ADMIN_AGENCY_CODE IN ('BLM','USFS')", fields: 'OBJECTID,ADMIN_AGENCY_CODE,ADMIN_UNIT_NAME,ADMIN_ST' };
const FS_CAMP = { id: 'fs-camp', url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecreationOpportunities_01/MapServer/0', where: "markeractivity = 'Dispersed Camping'" };

export async function fetchCamping(bounds, zoom, signal) {
  const [lands, sites] = await Promise.allSettled([
    queryFeatures(SMA, bounds, zoom, signal),
    queryFeatures(FS_CAMP, bounds, zoom, signal),
  ]);
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  return {
    failed: [lands, sites].filter((r) => r.status === 'rejected').length,
    lands: lands.status === 'fulfilled'
      ? lands.value.features.filter((f) => f.geometry).map((f) => ({
        key: `camp:${f.properties.OBJECTID}`,
        kind: f.properties.ADMIN_AGENCY_CODE === 'BLM' ? 'campBLM' : 'campFS',
        name: f.properties.ADMIN_AGENCY_CODE === 'BLM' ? 'BLM land' : 'National Forest',
        geometry: f.geometry,
      }))
      : [],
    sites: sites.status === 'fulfilled'
      ? sites.value.features.filter((f) => f.geometry?.type === 'Point').map((f) => ({ key: `site:${f.properties.objectid}`, props: f.properties, geometry: f.geometry }))
      : [],
  };
}

export async function fetchHuntUnits(bounds, zoom, signal) {
  if (!overlaps(bounds, HUNT_SOURCE.box)) return [];
  const res = await queryFeatures(HUNT_SOURCE, bounds, zoom, signal);
  return res.features.filter((f) => f.geometry).map((f) => ({
    key: `hunt:${f.properties.OBJECTID}`,
    name: f.properties.NAME ? `Hunt unit ${f.properties.NAME}` : 'Idaho hunt unit',
    geometry: f.geometry,
    bbox: bboxOf(f.geometry),
  }));
}

// Unofficial dirt roads and tracks from OpenStreetMap, read from OpenFreeMap's free vector tiles.
// Tiles come from a CDN, so they're fast, reliable, and the service worker can keep them for offline use.
const OFM_TILEJSON = 'https://tiles.openfreemap.org/planet';
const OFM_ZOOM = 14; // dirt tracks are only in the most detailed tiles
const MAX_TILES = 160;
let tileTemplate = null;
let libs = null;
const tileCache = new Map(); // "z/x/y" -> Promise<features[]>

const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

async function loadLibs() {
  libs ||= Promise.all([
    import('https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm'),
    import('https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.3/+esm'),
  ]).then(([pbf, vt]) => ({ Pbf: pbf.default, VectorTile: vt.VectorTile }))
    .catch((err) => { libs = null; throw err; });
  return libs;
}

async function getTemplate(signal) {
  if (!tileTemplate) {
    const tj = await fetch(OFM_TILEJSON, { signal }).then((r) => r.json());
    tileTemplate = tj.tiles[0];
  }
  return tileTemplate;
}

// Is this road segment an unofficial dirt road we want? (OpenMapTiles "transportation" layer)
function isDirtRoad(p) {
  if (p.class === 'track') return true;
  return p.class === 'minor' && p.surface === 'unpaved';
}

async function fetchTile(x, y, signal) {
  const key = `${OFM_ZOOM}/${x}/${y}`;
  if (!tileCache.has(key)) {
    const job = (async () => {
      const [{ Pbf, VectorTile }, tpl] = await Promise.all([loadLibs(), getTemplate(signal)]);
      const url = tpl.replace('{z}', OFM_ZOOM).replace('{x}', x).replace('{y}', y);
      const res = await fetch(url, { signal });
      if (res.status === 204 || res.status === 404) return []; // empty ocean/desert tile
      if (!res.ok) throw new Error(`OpenStreetMap tiles: HTTP ${res.status}`);
      const tile = new VectorTile(new Pbf(await res.arrayBuffer()));
      const layer = tile.layers.transportation;
      const out = [];
      for (let i = 0; layer && i < layer.length; i++) {
        const f = layer.feature(i);
        if (f.type !== 2 || !isDirtRoad(f.properties)) continue;
        const gj = f.toGeoJSON(x, y, OFM_ZOOM);
        const p = { ...f.properties, highway: f.properties.class === 'track' ? 'track' : 'unclassified' };
        out.push({
          key: `osm:${key}:${i}`,
          agency: 'OSM',
          kind: 'Track',
          name: p.class === 'track' ? 'Unofficial dirt track' : 'Unofficial dirt road',
          number: '',
          unit: 'OpenStreetMap',
          miles: lengthMiles(gj.geometry),
          geometry: gj.geometry,
          props: p,
        });
      }
      return out;
    })();
    tileCache.set(key, job);
    job.catch(() => tileCache.delete(key)); // don't remember failures
    if (tileCache.size > 600) tileCache.delete(tileCache.keys().next().value);
  }
  return tileCache.get(key);
}

export async function fetchOSM(bounds, signal) {
  const x0 = lon2x(bounds.west, OFM_ZOOM), x1 = lon2x(bounds.east, OFM_ZOOM);
  const y0 = lat2y(bounds.north, OFM_ZOOM), y1 = lat2y(bounds.south, OFM_ZOOM);
  const tiles = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([x, y]);
  // Nearest the center first, so a cut-off still shows the middle of the screen.
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  tiles.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
  const wanted = tiles.slice(0, MAX_TILES);

  // Fetch 8 tiles at a time.
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < wanted.length) {
      const [x, y] = wanted[next++];
      results.push(await fetchTile(x, y, signal).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e })));
    }
  }));
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const ok = results.filter((r) => r.ok);
  if (!ok.length && results.length) throw results[0].e;
  return { truncated: tiles.length > MAX_TILES || ok.length < results.length, features: ok.flatMap((r) => r.v) };
}

function lengthMiles(geom) {
  const lines = geom.type === 'LineString' ? [geom.coordinates] : geom.type === 'MultiLineString' ? geom.coordinates : [];
  return lines.reduce((sum, l) => sum + lineMiles(l), 0);
}

function lineMiles(coords) {
  let m = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lng1, lat1] = coords[i - 1];
    const [lng2, lat2] = coords[i];
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    m += 3958.8 * 2 * Math.asin(Math.sqrt(a));
  }
  return m;
}

// Fetch one official route source for a lat/lng box. Returns normalized features.
export async function fetchSource(src, bounds, zoom, signal) {
  const res = await queryFeatures(src, bounds, zoom, signal);
  const feats = res.features.filter((f) => f.geometry);
  return {
    truncated: feats.length >= 2000 || res.truncated,
    features: feats.map((f) => normalize(f, src)),
  };
}

const AGENCY_LABEL = { 'UT-TRAIL': 'Utah trail', 'UT-ROAD': 'Utah county road' };
export const agencyLabel = (f) => AGENCY_LABEL[f.agency] || `${f.agency} ${f.kind.toLowerCase()}`;

function normalize(f, src) {
  const p = f.properties || {};
  if (src.agency === 'UT-TRAIL') {
    return {
      key: `${src.id}:${p.OBJECTID}`,
      agency: src.agency,
      kind: src.kind,
      name: p.PrimaryName || p.SystemName || 'Unnamed motorized trail',
      number: p.ID || '',
      unit: [p.SystemName && `${p.SystemName} system`, p.OwnerSteward, p.County && `${p.County} County`].filter(Boolean).join(' · '),
      miles: lengthMiles(f.geometry),
      geometry: f.geometry,
      props: p,
    };
  }
  if (src.agency === 'UT-ROAD') {
    return {
      key: `${src.id}:${p.OBJECTID}`,
      agency: src.agency,
      kind: src.kind,
      name: p.FULLNAME || p.NAME || 'Unnamed county road',
      number: '',
      unit: /[a-z]/i.test(String(p.COUNTY_L || '')) ? `${String(p.COUNTY_L).replace(/^\d+\s*-?\s*/, '')} County` : '',
      miles: lengthMiles(f.geometry),
      geometry: f.geometry,
      props: p,
    };
  }
  if (src.agency === 'USFS') {
    return {
      key: `${src.id}:${p.objectid ?? p.OBJECTID}`,
      agency: 'USFS',
      kind: src.kind,
      name: p.name || 'Unnamed route',
      number: p.id || '',
      unit: [p.forestname, p.districtname].filter(Boolean).join(' · '),
      miles: p.gis_miles,
      geometry: f.geometry,
      props: p,
    };
  }
  return {
    key: `${src.id}:${p.OBJECTID}`,
    agency: 'BLM',
    kind: src.kind,
    name: p.ROUTE_PRMRY_NM || p.ROUTE_SCNDRY_SPCL_DSGNTN_NM || 'Unnamed BLM route',
    number: p.ROUTE_PLAN_ID || p.FAMS_ID || '',
    unit: [p.ADMIN_ST && `BLM ${p.ADMIN_ST}`, p.TMA_ID && `Travel area ${p.TMA_ID}`].filter(Boolean).join(' · '),
    miles: p.GIS_MILES ?? p.BLM_MILES,
    geometry: f.geometry,
    props: p,
  };
}
