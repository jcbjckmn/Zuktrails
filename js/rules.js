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
  seasonal: { label: 'Allowed, but closed for the season', color: '#e8890c' },
  check: { label: 'Allowed with limits: check details', color: '#1c7ed6' },
  rough: { label: 'Legal, but probably too rough or narrow for your rig', color: '#9c36b5' },
  no: { label: 'Not allowed for your rig', color: '#c92a2a' },
};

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

export function evaluate(feature, vehicle, date) {
  return feature.agency === 'USFS' ? evaluateFS(feature.props, vehicle, date) : evaluateBLM(feature.props, vehicle);
}
