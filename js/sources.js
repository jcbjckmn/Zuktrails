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

// Fetch one source for a lat/lng box. Returns normalized features.
export async function fetchSource(src, bounds, zoom, signal) {
  const { west, south, east, north } = bounds;
  // Simplify lines to about one screen pixel so big areas stay fast.
  const offset = 360 / (256 * 2 ** zoom);
  const params = new URLSearchParams({
    where: '1=1',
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
