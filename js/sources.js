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

// Unofficial dirt roads and tracks from OpenStreetMap (via the Overpass API).
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

export async function fetchOSM(bounds, signal) {
  const bb = [bounds.south, bounds.west, bounds.north, bounds.east].map((x) => x.toFixed(5)).join(',');
  const q = `[out:json][timeout:25];(
    way["highway"="track"](${bb});
    way["highway"="unclassified"]["surface"~"^(unpaved|dirt|gravel|ground|earth|sand|rock|compacted|fine_gravel|mud)$"](${bb});
  );out tags geom 4000;`;
  let lastErr;
  for (const base of OVERPASS) {
    try {
      const res = await fetch(base, { method: 'POST', body: new URLSearchParams({ data: q }), signal });
      if (!res.ok) throw new Error(`OpenStreetMap: HTTP ${res.status}`);
      const data = await res.json();
      const ways = (data.elements || []).filter((el) => el.type === 'way' && el.geometry?.length > 1);
      return {
        truncated: ways.length >= 4000,
        features: ways.map((w) => {
          const coords = w.geometry.map((g) => [g.lon, g.lat]);
          const t = w.tags || {};
          return {
            key: `osm:${w.id}`,
            agency: 'OSM',
            kind: 'Track',
            osmId: w.id,
            name: t.name || (t.ref ? `Track ${t.ref}` : 'Unofficial dirt road'),
            number: t.ref || '',
            unit: 'OpenStreetMap',
            miles: lengthMiles(coords),
            geometry: { type: 'LineString', coordinates: coords },
            props: t,
          };
        }),
      };
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      lastErr = err;
    }
  }
  throw lastErr;
}

function lengthMiles(coords) {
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
