// Trail rules: which vehicles are legal on a route, and whether it's open on a given date.
// Pure functions only (no map/DOM code) so they can be unit-tested with `node --test`.

// Vehicle profiles. `fs` = Forest Service MVUM fields that, if "open", let this vehicle on.
// `rank` = how much rough road the rig can handle (1 car … 3 real 4x4 / OHV).
export const VEHICLES = [
  {
    id: 'street4x4',
    label: 'Street-legal 4x4 (Samurai, Jeep, truck)',
    fs: ['highclearancevehicle', 'passengervehicle', 'fourwd_gt50inches'],
    rank: 3,
    ohv: false,
  },
  {
    id: 'awd',
    label: 'AWD / high-clearance 2WD (Subaru, 2WD pickup)',
    fs: ['highclearancevehicle', 'passengervehicle', 'twowd_gt50inches'],
    rank: 2,
    ohv: false,
  },
  { id: 'car', label: 'Regular car', fs: ['passengervehicle'], rank: 1, ohv: false },
  {
    id: 'sxs',
    label: 'Side-by-side wider than 50"',
    fs: ['other_ohv_gt50inches'],
    rank: 3,
    ohv: true,
  },
  {
    id: 'atv',
    label: 'ATV / UTV 50" or narrower',
    fs: ['atv', 'other_ohv_lt50inches', 'otherwheeled_ohv'],
    rank: 3,
    ohv: true,
  },
  { id: 'moto', label: 'Dirt bike', fs: ['motorcycle'], rank: 3, ohv: true, narrow: true },
];

// Every MVUM vehicle class, for the popup table.
export const FS_CLASSES = [
  ['passengervehicle', 'Passenger car'],
  ['highclearancevehicle', 'High-clearance vehicle'],
  ['fourwd_gt50inches', '4WD wider than 50"'],
  ['twowd_gt50inches', '2WD wider than 50"'],
  ['other_ohv_gt50inches', 'OHV / side-by-side wider than 50"'],
  ['atv', 'ATV'],
  ['other_ohv_lt50inches', 'OHV 50" or narrower'],
  ['otherwheeled_ohv', 'Other wheeled OHV'],
  ['motorcycle', 'Motorcycle'],
  ['tracked_ohv_gt50inches', 'Tracked OHV wider than 50"'],
  ['tracked_ohv_lt50inches', 'Tracked OHV 50" or narrower'],
];

export const STATUS = {
  open: { label: 'Open for your rig', color: '#2f9e44' },
  likely: { label: 'Unofficial, but probably legal', color: '#74b816' },
  seasonal: { label: 'Allowed, but closed for the season', color: '#e8890c' },
  check: { label: 'Allowed with limits: check details', color: '#1c7ed6' },
  rough: { label: 'Legal, but probably too rough or narrow for your rig', color: '#9c36b5' },
  unknown: { label: 'Unofficial: legal status unknown', color: '#868e96' },
  no: { label: 'Not allowed for your rig', color: '#c92a2a' },
};

// Draw order (later = on top).
export const STATUS_ORDER = { no: 0, unknown: 1, rough: 2, seasonal: 3, check: 4, likely: 5, open: 6 };

// Land / OHV area types, from most to least restrictive.
export const AREAS = {
  closed: { label: 'BLM area closed to motor vehicles', color: '#c92a2a', fill: 0.12 },
  fs: { label: 'National Forest: official routes only', color: '#2b8a3e', fill: 0.0 },
  designated: { label: 'BLM: designated routes only', color: '#1c7ed6', fill: 0.0 },
  existing: { label: 'BLM: any existing route is OK', color: '#74b816', fill: 0.08 },
  open: { label: 'BLM Open area: drive anywhere', color: '#2f9e44', fill: 0.22 },
};
const AREA_RANK = { closed: 0, fs: 1, designated: 2, existing: 3, open: 4 };

// "fourwd_gt50inches" -> "fourwd_gt50_datesopen", "atv" -> "atv_datesopen"
export function datesField(field) {
  return field.replace('inches', '') + '_datesopen';
}

const isOpenValue = (v) => typeof v === 'string' && v.trim().toLowerCase() === 'open';

// Parse "06/15-10/31" or "05/01-11/15, 12/01-03/31" into [{start:615,end:1031}, …]
export function parseRanges(text) {
  if (!text) return [];
  const out = [];
  const re = /(\d{1,2})\s*\/\s*(\d{1,2})\s*[-–]\s*(\d{1,2})\s*\/\s*(\d{1,2})/g;
  let m;
  while ((m = re.exec(text))) {
    out.push({ start: +m[1] * 100 + +m[2], end: +m[3] * 100 + +m[4] });
  }
  return out;
}

const md = (date) => (date.getMonth() + 1) * 100 + date.getDate();
const inRange = (x, r) => (r.start <= r.end ? x >= r.start && x <= r.end : x >= r.start || x <= r.end);

function nextOpening(ranges, date) {
  let best = null;
  for (const r of ranges) {
    const month = Math.floor(r.start / 100) - 1;
    const day = r.start % 100;
    let d = new Date(date.getFullYear(), month, day);
    if (d <= date) d = new Date(date.getFullYear() + 1, month, day);
    if (!best || d < best) best = d;
  }
  return best;
}

// Is a "dates open" string open on `date`? Blank means open all year.
export function checkDates(text, date) {
  const t = (text || '').trim();
  if (!t || /year\s*-?\s*long|all\s*year/i.test(t)) return { openNow: true, yearlong: true, text: t };
  const ranges = parseRanges(t);
  if (!ranges.length) return { openNow: null, text: t }; // unreadable — let the user check
  const x = md(date);
  if (ranges.some((r) => inRange(x, r))) return { openNow: true, text: t };
  return { openNow: false, nextOpen: nextOpening(ranges, date), text: t };
}

// Forest Service (MVUM) route.
export function evaluateFS(props, vehicle, date) {
  let seasonal = null;
  let unclear = null;
  for (const f of vehicle.fs) {
    if (!isOpenValue(props[f])) continue;
    const r = checkDates(props[datesField(f)], date);
    if (r.openNow === true) return { status: 'open', field: f, dates: r.text || 'All year' };
    if (r.openNow === null) unclear = { status: 'check', field: f, dates: r.text, reason: 'Unusual dates format' };
    else if (!seasonal || r.nextOpen < seasonal.nextOpen) seasonal = { status: 'seasonal', field: f, dates: r.text, nextOpen: r.nextOpen };
  }
  return unclear || seasonal || { status: 'no' };
}

// What a BLM "observed route use class" asks of a vehicle.
export function blmRequirement(useClass) {
  const c = (useClass || '').toUpperCase();
  if (!c || c.includes('UNK')) return null;
  if (c.includes('SINGLE') || c.includes('MOTORCYCLE')) return { rank: 3, narrowOnly: true, label: 'Single track (motorcycle)' };
  if (c.includes('ATV') || c.includes('UTV') || c.includes('OHV')) return { rank: 3, ohvOnly: true, label: 'OHV-width trail' };
  if (c.includes('4WD') && (c.includes('HIGH') || c.includes('SPECIAL'))) return { rank: 3, label: '4WD high clearance' };
  if (c.includes('4WD')) return { rank: 3, label: '4WD' };
  if (c.includes('2WD') && c.includes('HIGH')) return { rank: 2, label: '2WD high clearance' };
  if (c.includes('2WD')) return { rank: 1, label: '2WD low clearance' };
  return null;
}

// BLM (GTLF) route. BLM data has less detail than the Forest Service, so "check" is common.
export function evaluateBLM(props, vehicle) {
  const dsg = (props.PLAN_OHV_ROUTE_DSGNTN || '').toUpperCase();
  const mode = (props.PLAN_MODE_TRNSPRT || '').toUpperCase();
  const access = (props.PLAN_ACCESS_RSTRCT || '').toUpperCase();
  const seasonalFlag = (props.PLAN_SEASON_RSTRCT_CODE || '').toUpperCase() === 'YES';

  if (dsg === 'CLOSED') return { status: 'no', reason: 'Closed to OHV use' };
  if (mode.startsWith('NON-')) return { status: 'no', reason: 'Non-motorized route' };
  if (access === 'ALL' || access.includes('ADMIN') || access.includes('AUTHORIZED'))
    return { status: 'no', reason: 'Not open to the public' };

  const req = blmRequirement(props.OBSRVE_ROUTE_USE_CLASS);
  if (req) {
    if (req.narrowOnly && !vehicle.narrow) return { status: 'rough', reason: `Surveyed as: ${req.label}` };
    if (req.ohvOnly && !vehicle.ohv) return { status: 'rough', reason: `Surveyed as: ${req.label}` };
    if (vehicle.rank < req.rank) return { status: 'rough', reason: `Surveyed as: ${req.label}` };
  }

  const reasons = [];
  if (dsg === 'LIMITED' || !dsg) reasons.push(props.OHV_ROUTE_DSGNTN_LIM || (dsg ? 'Limited use' : 'Designation not recorded'));
  if (props.OHV_DSGNTN_LIM_EXPLAIN) reasons.push(props.OHV_DSGNTN_LIM_EXPLAIN);
  if (seasonalFlag) reasons.push('Has a seasonal restriction (dates not published)');
  if (reasons.length) return { status: 'check', reason: reasons.join(' · ') };
  return { status: 'open', reason: req ? `Surveyed as: ${req.label}` : '' };
}

// ---------- OHV areas ----------

// Turn a BLM OHV area record (state services use two schemas) into one of the AREAS kinds.
export function classifyBLMArea(props) {
  const d = String(props.LUP_OHV_DSGNTN ?? props.OHV_DSG ?? '').toUpperCase();
  const lim = String(props.OHV_LMTN_CD ?? props.RESTRICT_CD ?? '').toUpperCase();
  if (d.includes('CLOSED')) return 'closed';
  if (d.startsWith('OPEN')) return 'open';
  if (d.includes('LIMITED')) return d.includes('EXIST') || lim.includes('EXIST') ? 'existing' : 'designated';
  return null; // undesignated / unknown
}

// Ray-casting point-in-polygon for GeoJSON Polygon / MultiPolygon. pt = [lng, lat].
function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function pointInGeometry(pt, geom) {
  if (!geom) return false;
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  return polys.some((rings) => rings.length && inRing(pt, rings[0]) && !rings.slice(1).some((h) => inRing(pt, h)));
}

// Middle vertex of a line, good enough to tell which area a track is in.
export function midpoint(geom) {
  const lines = geom.type === 'LineString' ? [geom.coordinates] : geom.type === 'MultiLineString' ? geom.coordinates : [];
  const longest = lines.reduce((a, b) => (b.length > a.length ? b : a), []);
  return longest[Math.floor(longest.length / 2)] || null;
}

// Most restrictive area containing the point. areas = [{kind, geometry, bbox, ...}]
export function areaAt(pt, areas) {
  let best = null;
  for (const a of areas) {
    const [w, s, e, n] = a.bbox;
    if (pt[0] < w || pt[0] > e || pt[1] < s || pt[1] > n) continue;
    if (!pointInGeometry(pt, a.geometry)) continue;
    if (!best || AREA_RANK[a.kind] < AREA_RANK[best.kind]) best = a;
  }
  return best;
}

// ---------- unofficial tracks (OpenStreetMap) ----------

const DENY = ['no', 'private', 'agricultural', 'forestry', 'permit', 'customers', 'delivery', 'military'];
const denied = (v) => DENY.includes(String(v || '').toLowerCase());
const allowedTag = (v) => ['yes', 'permissive', 'designated'].includes(String(v || '').toLowerCase());

// How much rig an OSM track needs, from its tags.
export function osmRequirement(t) {
  let rank = 1;
  const grade = String(t.tracktype || '');
  if (grade === 'grade3') rank = 2;
  if (grade === 'grade4' || grade === 'grade5') rank = 3;
  if (String(t['4wd_only']).toLowerCase() === 'yes') rank = 3;
  if (['very_bad', 'horrible', 'very_horrible', 'impassable'].includes(t.smoothness)) rank = 3;
  else if (t.smoothness === 'bad' && rank < 2) rank = 2;
  const width = parseFloat(t.width ?? t.est_width);
  const ohvOnly = Number.isFinite(width) && width <= 1.5;
  return { rank, ohvOnly };
}

export function evaluateOSM(tags, vehicle, area) {
  const t = tags || {};
  if (denied(t.motor_vehicle) || (denied(t.access) && !allowedTag(t.motor_vehicle)))
    return { status: 'no', reason: 'Marked private or closed to motor vehicles on OpenStreetMap' };
  if (!vehicle.ohv && denied(t.motorcar)) return { status: 'no', reason: 'Marked closed to cars on OpenStreetMap' };
  if (vehicle.id === 'atv' && denied(t.atv)) return { status: 'no', reason: 'Marked closed to ATVs on OpenStreetMap' };
  if (vehicle.id === 'moto' && denied(t.motorcycle)) return { status: 'no', reason: 'Marked closed to motorcycles on OpenStreetMap' };

  let result;
  switch (area?.kind) {
    case 'closed':
      return { status: 'no', reason: 'Inside a BLM area closed to motor vehicles' };
    case 'fs':
      return {
        status: 'no',
        reason: 'National Forest land: only routes on the official Motor Vehicle Use Map are legal. If an official route runs here, it is drawn on top of this one.',
      };
    case 'designated':
      return { status: 'unknown', reason: 'This BLM area only allows designated routes. Legal only if it matches an official route.' };
    case 'existing':
      result = { status: 'likely', reason: 'In a BLM area where driving existing routes is allowed. Routes made after the plan was written may not count.' };
      break;
    case 'open':
      result = { status: 'open', reason: 'In a BLM Open area: cross-country travel is allowed' };
      break;
    default:
      return { status: 'unknown', reason: 'Not on any official map, and the land status here is unknown (could be private, state, or other land).' };
  }

  const req = osmRequirement(t);
  if (req.ohvOnly && !vehicle.ohv) return { status: 'rough', reason: `Narrow track (${t.width || t.est_width} m). ${result.reason}` };
  if (vehicle.rank < req.rank) return { status: 'rough', reason: `Mapped as a rough track. ${result.reason}` };
  return result;
}

export function evaluate(feature, vehicle, date) {
  if (feature.agency === 'USFS') return evaluateFS(feature.props, vehicle, date);
  if (feature.agency === 'OSM') return evaluateOSM(feature.props, vehicle, feature.area);
  return evaluateBLM(feature.props, vehicle);
}
