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

// Land / OHV area types. `shade` = drawn on the map; the rest are only used to judge unofficial tracks.
export const AREAS = {
  closed: { label: 'Closed to motor vehicles', color: '#c92a2a', fill: 0.12, shade: true },
  private: { label: 'Private land', color: '#c92a2a', fill: 0 },
  tribal: { label: 'Tribal land', color: '#c92a2a', fill: 0 },
  fs: { label: 'National Forest: official routes only', color: '#2b8a3e', fill: 0 },
  park: { label: 'Park: park roads only', color: '#1c7ed6', fill: 0 },
  designated: { label: 'Designated routes only', color: '#1c7ed6', fill: 0 },
  trustUT: { label: 'Utah trust land: public-access roads only', color: '#1c7ed6', fill: 0 },
  existing: { label: 'BLM: any existing route is OK', color: '#74b816', fill: 0.08, shade: true },
  endowID: { label: 'Idaho endowment land: OHVs allowed unless posted', color: '#74b816', fill: 0 },
  open: { label: 'BLM Open area: drive anywhere', color: '#2f9e44', fill: 0.22, shade: true },
};
// Most restrictive first: when areas overlap (e.g. private land inside a BLM open area), the lower rank wins.
const AREA_RANK = { closed: 0, private: 1, tribal: 2, fs: 3, park: 4, designated: 5, trustUT: 6, existing: 7, endowID: 8, open: 9 };

// Utah land ownership (Trust Lands Administration statewide layer).
export function classifyUtahLand(p) {
  const owner = String(p.owner || '').toUpperCase();
  const agency = String(p.agency || '').toUpperCase();
  const admin = String(p.admin || '').toUpperCase();
  if (owner === 'PRIVATE') return 'private';
  if (owner === 'TRIBAL') return 'tribal';
  if (agency === 'SITLA') return 'trustUT';
  if (agency === 'DOD' || agency === 'DOE') return 'closed';
  if (agency === 'NPS' || admin === 'USP') return 'park';
  if (admin === 'UDWR' || agency === 'USFWS') return 'designated';
  return null; // BLM / Forest Service are handled by their own data
}

// Idaho land status (Idaho Transportation Department statewide layer).
export function classifyIdahoLand(p) {
  switch (String(p.MGMT_AGNCY || '').toUpperCase()) {
    case 'STATE': return 'endowID';
    case 'STATEFG': case 'NWR': return 'designated';
    case 'STATEPR': case 'NPS': return 'park';
    case 'MIL': case 'DOE': return 'closed';
    case 'IR': return 'tribal';
    default: return null;
  }
}

// Dispersed camping rules by land type (shown when you tap the camping shading).
export const CAMPING = {
  campBLM: {
    title: 'Dispersed camping allowed (BLM land)',
    rules: [
      'Free camping on most BLM land outside developed recreation sites, unless signs say otherwise.',
      'Usually up to 14 days within a 28-day period. After that, move at least 25 miles away.',
      'Use spots that were already camped in, and stay on routes open to your vehicle to get there.',
      'Pack out all trash. Check for fire restrictions.',
    ],
  },
  campFS: {
    title: 'Dispersed camping allowed (National Forest)',
    rules: [
      'Free camping in most of the forest outside campgrounds and developed sites, unless the forest has a closure order.',
      'Usually up to 14 days (some forests allow 16).',
      'Vehicles: park right next to an open road unless the forest’s Motor Vehicle Use Map shows a dispersed-camping corridor, which lets you drive a set distance off the road to camp.',
      'Some popular areas only allow camping at designated sites. Check the forest’s current orders.',
    ],
  },
  trustUT: {
    title: 'Camping allowed (Utah trust land)',
    rules: [
      'Low-impact camping without a permit is allowed.',
      'Up to 15 consecutive days in one spot. Then stay off trust lands within 5 miles for 15 days.',
      'Don’t camp within 100 ft of any water source.',
      'Vehicles only on roads with public access rights.',
    ],
  },
  endowID: {
    title: 'Camping allowed (Idaho endowment land)',
    rules: [
      'Temporary camping is allowed, unless the area is posted “closed to camping”.',
      'Up to 14 days within any 28 days. Then move camp and all gear more than 5 miles.',
      'Don’t leave belongings unattended for more than 48 hours.',
      'Campfires only in a ring 3 ft wide or smaller, and follow fire restrictions.',
    ],
  },
};

// Idaho Fish & Game motorized hunting rule: Aug 30 – Dec 1 in listed hunt units.
export function inIdahoHuntSeason(date) {
  const x = (date.getMonth() + 1) * 100 + date.getDate();
  return x >= 830 && x <= 1201;
}

// ---------- Utah state trail data and county roads ----------

export function evaluateUtahTrail(p, vehicle) {
  const system = p.SystemName ? `Part of the ${p.SystemName} trail system. ` : '';
  const roadLike = String(p.CartoCode || '').startsWith('4');
  const note = `${system}From Utah's statewide trail data. Season closures aren't included, so check with the land manager.`;
  if (roadLike) {
    if (vehicle.id === 'car') return { status: 'check', reason: `Dirt OHV route, probably rough for a regular car. ${note}` };
    return { status: 'open', reason: note };
  }
  if (vehicle.id === 'moto') return { status: 'open', reason: note };
  return { status: 'check', reason: `Motorized trail, may be too narrow for your rig. ${note}` };
}

export function evaluateUtahRoad(p, vehicle) {
  const access = String(p.ACCESSCODE || '').toUpperCase();
  const fourWD = access === 'F' || String(p.CARTOCODE) === '16';
  if (access === 'A') return { status: 'no', reason: 'Authorized vehicles only' };
  if (fourWD && vehicle.rank < 3) return { status: 'rough', reason: '4WD and/or high clearance may be required' };
  if (access === 'G') return { status: 'check', reason: 'Gated road: may be locked' };
  if (access === 'S') return { status: 'check', reason: 'Seasonal road: may be closed part of the year' };
  if (vehicle.ohv) {
    return {
      status: 'check',
      reason: 'Public county road. Utah allows OHVs on many unpaved county roads, but counties can close them, so check county rules. Street-legal OHVs are fine.',
    };
  }
  return { status: 'open', reason: `Public county road${fourWD ? ': 4WD and/or high clearance may be required' : ''}` };
}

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
      return { status: 'no', reason: 'Inside an area closed to motor vehicles' };
    case 'private':
      return { status: 'no', reason: 'Private land: you need the owner’s permission.' };
    case 'tribal':
      return { status: 'no', reason: 'Tribal land: needs a tribal permit. Check with the tribe.' };
    case 'park':
      return { status: 'unknown', reason: 'Park land: vehicles only on park roads, and some need a permit. Legal only if this is a park road.' };
    case 'trustUT':
      return {
        status: 'unknown',
        reason: 'Utah trust land: closed to vehicles except roads with public access rights, and cross-country is illegal. County roads crossing it are fine.',
      };
    case 'endowID':
      result = {
        status: 'likely',
        reason: 'Idaho endowment land: OHVs are allowed unless the area is posted closed. Gated roads are open only to vehicles 50" or narrower.',
      };
      break;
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
  if (feature.agency === 'UT-TRAIL') return evaluateUtahTrail(feature.props, vehicle);
  if (feature.agency === 'UT-ROAD') return evaluateUtahRoad(feature.props, vehicle);
  return evaluateBLM(feature.props, vehicle);
}
