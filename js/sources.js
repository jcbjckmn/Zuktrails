// Live public data sources. Both are ArcGIS REST services that return GeoJSON for a map box.

const FS = 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer';
const BLM = 'https://gis.blm.gov/arcgis/rest/services/transportation/BLM_Natl_GTLF_Public_Display/MapServer';

export const SOURCES = [
  { id: 'fs-trails', agency: 'USFS', kind: 'Trail', url: `${FS}/2/query`, group: 'usfs' },
  { id: 'fs-roads', agency: 'USFS', kind: 'Road', url: `${FS}/1/query`, group: 'usfs' },
  { id: 'blm-roads', agency: 'BLM', kind: 'Road', url: `${BLM}/0/query`, group: 'blm' },
  { id: 'blm-roads-ltd', agency: 'BLM', kind: 'Road', url: `${BLM}/1/query`, group: 'blm' },
  { id: 'blm-trails', agency: 'BLM', kind: 'Trail', url: `${BLM}/2/query`, group: 'blm' },
  { id: 'blm-trails-ltd', agency: 'BLM', kind: 'Trail', url: `${BLM}/3/query`, group: 'blm' },
];

// OHV area polygons. BLM publishes these per state; `box` = rough state extent so we only ask
// the services that cover the screen. FS land is used to flag unofficial tracks in National Forests.
export const AREA_SOURCES = [
  { id: 'blm-co', state: 'CO', url: 'https://gis.blm.gov/coarcgis/rest/services/transportation/BLM_CO_TMAP/MapServer/0', box: [-109.1, 36.9, -102.0, 41.1] },
  { id: 'blm-ut', state: 'UT', url: 'https://gis.blm.gov/utarcgis/rest/services/Transportation/BLM_UT_OHV/MapServer/0', box: [-114.1, 36.9, -109.0, 42.1] },
  { id: 'blm-az', state: 'AZ', url: 'https://gis.blm.gov/azarcgis/rest/services/transportation/BLM_AZ_TMAP/MapServer/2', box: [-114.9, 31.3, -109.0, 37.1] },
  { id: 'blm-ca', state: 'CA', url: 'https://gis.blm.gov/caarcgis/rest/services/transportation/BLM_CA_OHV/MapServer/0', box: [-124.5, 32.5, -114.0, 42.1] },
  { id: 'blm-or', state: 'OR/WA', url: 'https://gis.blm.gov/orarcgis/rest/services/Special_Management_Area/BLM_OR_OHV_Designation_Publication/MapServer/0', box: [-124.8, 41.9, -116.4, 49.1] },
  { id: 'fs-land', fs: true, url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_BasicOwnership_01/MapServer/0', where: "ownerclassification = 'USDA FOREST SERVICE'" },
];

const overlaps = (b, box) => !(box[2] < b.west || box[0] > b.east || box[3] < b.south || box[1] > b.north);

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

export async function fetchAreas(bounds, zoom, signal, classify) {
  const active = AREA_SOURCES.filter((s) => s.fs || overlaps(bounds, s.box));
  const results = await Promise.allSettled(active.map(async (src) => {
    const [res, dom] = await Promise.all([
      fetch(`${src.url}/query?${queryParams(bounds, zoom, src.where)}`, { signal }).then((r) => r.json()),
      src.fs ? {} : domains(src.url, signal),
    ]);
    if (res.error) throw new Error(res.error.message);
    return (res.features || []).filter((f) => f.geometry).map((f) => {
      const p = { ...f.properties };
      for (const [field, codes] of Object.entries(dom)) if (p[field] != null && codes[String(p[field])]) p[field] = codes[String(p[field])];
      const kind = src.fs ? 'fs' : classify(p);
      if (!kind) return null;
      return {
        key: `${src.id}:${p.OBJECTID ?? p.objectid}`,
        kind,
        source: src,
        name: src.fs ? p.forestname || 'National Forest' : p.OHV_AREA_NM || p.LUP_NM || 'BLM OHV area',
        props: p,
        geometry: f.geometry,
        bbox: bboxOf(f.geometry),
      };
    }).filter(Boolean);
  }));
  const failed = results.filter((r) => r.status === 'rejected' && r.reason?.name !== 'AbortError').length;
  return { areas: results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])), failed };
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
  const params = queryParams(bounds, zoom);
  const res = await fetch(`${src.url}?${params}`, { signal });
  if (!res.ok) throw new Error(`${src.agency} ${src.kind}s: HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(`${src.agency} ${src.kind}s: ${data.error.message || 'error'}`);
  const feats = (data.features || []).filter((f) => f.geometry);
  return {
    truncated: feats.length >= 2000 || data.exceededTransferLimit || data.properties?.exceededTransferLimit,
    features: feats.map((f) => normalize(f, src)),
  };
}

function normalize(f, src) {
  const p = f.properties || {};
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
