import {
  VEHICLES, FS_CLASSES, STATUS, STATUS_ORDER, AREAS, evaluate, datesField, checkDates,
  areaAt, midpoint, pointInGeometry, inIdahoHuntSeason, CAMPING,
} from './rules.js';
import { SOURCES, fetchSource, fetchAreas, fetchOSM, fetchHuntUnits, fetchCamping, overlaps, agencyLabel } from './sources.js';

const MIN_ZOOM = 10; // below this the boxes get too big for the services
const OSM_MIN_ZOOM = 13; // unofficial tracks come from detailed map tiles; load them when zoomed in
const $ = (id) => document.getElementById(id);

// ---------- saved settings (per browser, optional) ----------
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('zt:' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('zt:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// ---------- map ----------
const topo = L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
  { maxZoom: 19, attribution: 'Topo © Esri, HERE, Garmin, USGS, NGA, EPA, NPS' },
);
const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '© OpenStreetMap contributors',
});
const satellite = L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  { maxZoom: 19, attribution: 'Imagery © Esri' },
);

const start = store.get('view', { lat: 39.5, lng: -105.8, zoom: 10 }); // Colorado high country
const map = L.map('map', { zoomControl: false, layers: [topo] }).setView([start.lat, start.lng], start.zoom);
L.control.zoom({ position: 'topright' }).addTo(map);
L.control.layers({ Topo: topo, Streets: streets, Satellite: satellite }, null, { position: 'topright' }).addTo(map);
L.control.scale({ imperial: true, metric: false, position: 'bottomright' }).addTo(map);

map.createPane('camp').style.zIndex = 340; // camping shading, lowest
map.createPane('areas').style.zIndex = 350; // under the routes
map.createPane('sites').style.zIndex = 450; // campsite markers above routes
const campLayer = L.layerGroup().addTo(map);
const areaLayer = L.layerGroup().addTo(map);
const routeLayer = L.layerGroup().addTo(map);
let features = []; // official routes
let tracks = []; // unofficial OSM tracks
let areas = []; // OHV areas + land ownership
let areasVersion = 0;
let huntUnits = []; // Idaho motorized hunting rule units
let campLands = []; // BLM + National Forest land for the camping overlay
let campSites = []; // known Forest Service dispersed camping spots
let selectedKey = null;

// ---------- controls ----------
const vehicleSel = $('vehicle');
for (const v of VEHICLES) vehicleSel.add(new Option(v.label, v.id));
vehicleSel.value = store.get('vehicle', 'street4x4');

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
$('date').value = todayISO();
$('src-usfs').checked = store.get('usfs', true);
$('src-blm').checked = store.get('blm', true);
$('src-osm').checked = store.get('osm', true);
$('src-state').checked = store.get('state', true);
$('src-camp').checked = store.get('camp', false);
$('src-areas').checked = store.get('areas', true);
$('onlyMine').checked = store.get('onlyMine', false);

const vehicle = () => VEHICLES.find((v) => v.id === vehicleSel.value) || VEHICLES[0];
const tripDate = () => {
  const [y, m, d] = ($('date').value || todayISO()).split('-').map(Number);
  return new Date(y, m - 1, d);
};

$('legend').innerHTML = Object.entries(STATUS)
  .map(([k, s]) => `<li><i style="background:${s.color}"></i>${s.label}</li>`)
  .join('');
$('areaLegend').innerHTML = ['open', 'existing', 'closed']
  .map((k) => `<li><i class="swatch-area" style="--c:${AREAS[k].color}"></i>${AREAS[k].label}</li>`)
  .join('');

vehicleSel.addEventListener('change', () => { store.set('vehicle', vehicleSel.value); draw(); });
$('date').addEventListener('change', draw);
$('onlyMine').addEventListener('change', (e) => { store.set('onlyMine', e.target.checked); draw(); });
for (const g of ['usfs', 'blm', 'state', 'osm', 'areas', 'camp']) {
  $('src-' + g).addEventListener('change', (e) => { store.set(g, e.target.checked); load(); });
}

if (window.matchMedia('(max-width: 640px)').matches) {
  $('panel').classList.add('collapsed');
  $('panelToggle').setAttribute('aria-expanded', 'false');
}
$('panelToggle').addEventListener('click', () => {
  const open = $('panel').classList.toggle('collapsed') === false;
  $('panelToggle').setAttribute('aria-expanded', String(open));
});

$('locate').addEventListener('click', () => {
  if (!navigator.geolocation) return setStatus('Your browser can’t share location.');
  setStatus('Finding you…');
  navigator.geolocation.getCurrentPosition(
    (p) => map.setView([p.coords.latitude, p.coords.longitude], 12),
    () => setStatus('Couldn’t get your location. Pan the map instead.'),
    { enableHighAccuracy: false, timeout: 10000 },
  );
});

function setStatus(msg, isError = false) {
  $('status').textContent = msg;
  $('status').classList.toggle('error', isError);
}

// ---------- loading ----------
let controller = null;
let timer = null;

function scheduleLoad() {
  clearTimeout(timer);
  timer = setTimeout(load, 350);
  const c = map.getCenter();
  store.set('view', { lat: +c.lat.toFixed(4), lng: +c.lng.toFixed(4), zoom: map.getZoom() });
}
map.on('moveend', scheduleLoad);

async function load() {
  controller?.abort();
  if (map.getZoom() < MIN_ZOOM) {
    features = []; tracks = []; areas = []; huntUnits = []; campLands = []; campSites = []; areasVersion++;
    draw();
    drawCamping();
    return setStatus('Zoom in closer to load trails.');
  }
  const want = {
    usfs: $('src-usfs').checked,
    blm: $('src-blm').checked,
    state: $('src-state').checked,
    osm: $('src-osm').checked && map.getZoom() >= OSM_MIN_ZOOM,
    areas: $('src-areas').checked,
    camp: $('src-camp').checked,
  };
  controller = new AbortController();
  const signal = controller.signal;
  const b = map.getBounds();
  const box = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
  const zoom = map.getZoom();
  const active = SOURCES.filter((s) => want[s.group] && overlaps(box, s.box) && zoom >= (s.minZoom || 0));
  setStatus('Loading trails…');

  const errors = new Set();
  let truncated = false;
  const pending = new Set();

  // Redraw at most once per frame while results stream in.
  let drawQueued = false;
  const queueDraw = () => {
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(() => { drawQueued = false; if (!signal.aborted) draw(); });
  };

  const report = () => {
    const stateCount = features.filter((f) => f.agency.startsWith('UT-')).length;
    let msg = `${features.length - stateCount} official routes`;
    if (stateCount) msg += `, ${stateCount} Utah trails & county roads`;
    if (want.osm) msg += `, ${tracks.length} unofficial`;
    msg += ' in view.';
    const openAreas = areas.filter((a) => a.kind === 'open').length;
    if (want.areas && openAreas) msg += ` ${openAreas} drive-anywhere area${openAreas > 1 ? 's' : ''}.`;
    if (want.camp && !pending.has('camping')) {
      msg += campLands.length || campSites.length
        ? ` Camping shown (tan)${campSites.length ? `, ${campSites.length} known campsite${campSites.length > 1 ? 's' : ''}` : ''}.`
        : ' No BLM or National Forest land here for dispersed camping.';
    }
    if ($('src-osm').checked && !want.osm) msg += ` Zoom in ${OSM_MIN_ZOOM - zoom} more step${OSM_MIN_ZOOM - zoom > 1 ? 's' : ''} to see unofficial dirt roads.`;
    const utRoads = SOURCES.find((x) => x.id === 'ut-roads');
    if (want.state && zoom < utRoads.minZoom && overlaps(box, utRoads.box)) msg += ` Zoom in ${utRoads.minZoom - zoom} more step${utRoads.minZoom - zoom > 1 ? 's' : ''} for Utah county roads.`;
    if (huntUnits.length && inIdahoHuntSeason(tripDate())) msg += ' Idaho motorized hunting rule is in effect on your trip date (orange outlines).';
    if (truncated) msg += ' Some were cut off: zoom in to see all.';
    if (errors.size) msg += ` Couldn’t reach ${[...errors].join(', ')} data right now.`;
    if (pending.size) msg += ` Still loading ${[...pending].join(', ')}…`;
    setStatus(msg, !pending.size && errors.size > 0 && features.length === 0 && tracks.length === 0);
  };

  const track = (label, job) => {
    pending.add(label);
    return job.finally(() => { pending.delete(label); if (!signal.aborted) report(); });
  };

  // Route sources load one by one and draw as each arrives. Routes from sources still loading
  // stay on screen from the last load, so panning doesn't make everything blink.
  const bySource = new Map();
  for (const f of features) {
    const id = f.key.slice(0, f.key.indexOf(':'));
    if (!bySource.has(id)) bySource.set(id, []);
    bySource.get(id).push(f);
  }
  for (const id of [...bySource.keys()]) if (!active.some((x) => x.id === id)) bySource.delete(id);
  const rebuild = () => {
    const seen = new Set();
    features = [];
    for (const list of bySource.values()) for (const f of list) if (!seen.has(f.key)) { seen.add(f.key); features.push(f); }
    queueDraw();
  };
  rebuild();

  const labelFor = (x) => (x.agency === 'UT-ROAD' ? 'Utah county roads' : x.agency === 'UT-TRAIL' ? 'Utah trails' : 'official routes');
  const routeJobs = active.map((x) => track(labelFor(x), fetchSource(x, box, zoom, signal).then((r) => {
    if (signal.aborted) return;
    bySource.set(x.id, r.features);
    truncated ||= r.truncated;
    rebuild();
  }).catch((err) => {
    if (err.name === 'AbortError') return;
    errors.add(x.agency.startsWith('UT-') ? 'Utah' : x.agency);
    bySource.delete(x.id);
    rebuild();
  })));

  // Areas are needed to judge OSM tracks and to shade state camping land, even when area shading is hidden.
  const areaJob = (want.areas || want.osm || want.camp)
    ? track('land data', fetchAreas(box, zoom, signal).then((r) => {
      if (signal.aborted) return;
      areas = r.areas;
      areasVersion++;
      if (r.failed) errors.add('some land');
      drawCamping();
      queueDraw();
    }).catch((err) => { if (err.name !== 'AbortError') errors.add('land'); }))
    : Promise.resolve((areas = [], areasVersion++));

  const osmJob = want.osm
    ? track('unofficial roads', fetchOSM(box, signal).then((r) => {
      if (signal.aborted) return;
      tracks = r.features;
      truncated ||= r.truncated;
      queueDraw();
    }).catch((err) => { if (err.name !== 'AbortError') errors.add('OpenStreetMap'); }))
    : Promise.resolve((tracks = []));

  const huntJob = fetchHuntUnits(box, zoom, signal)
    .then((units) => { if (!signal.aborted) { huntUnits = units; queueDraw(); } })
    .catch(() => { huntUnits = []; });

  const campJob = want.camp
    ? track('camping', fetchCamping(box, zoom, signal).then((r) => {
      if (signal.aborted) return;
      campLands = r.lands;
      campSites = r.sites;
      if (r.failed) errors.add('camping');
      drawCamping();
    }).catch((err) => { if (err.name !== 'AbortError') errors.add('camping'); }))
    : Promise.resolve((campLands = [], campSites = [], drawCamping()));

  report();
  await Promise.allSettled([...routeJobs, areaJob, osmJob, huntJob, campJob]);
  if (!signal.aborted) report();
}

// ---------- drawing ----------
// ---------- dispersed camping overlay ----------
const CAMP_COLOR = '#a0702a';
const tentIcon = L.divIcon({
  className: 'tent-icon',
  html: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff" stroke="#a0702a" stroke-width="2"/><path d="M5 17 L12 6 L19 17 Z M12 6 L12 17 M9.5 17 L12 12.5 L14.5 17" fill="none" stroke="#7a4f12" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

function drawCamping() {
  campLayer.clearLayers();
  if (!$('src-camp').checked) return;
  const shade = (geometry, kind) => {
    const layer = L.geoJSON(geometry, {
      pane: 'camp',
      style: { color: CAMP_COLOR, weight: 0.8, opacity: 0.5, fillColor: CAMP_COLOR, fillOpacity: 0.16 },
    });
    layer.on('click', (ev) => L.popup({ maxWidth: 320 }).setLatLng(ev.latlng).setContent(campPopupHTML(kind, ev.latlng)).openOn(map));
    campLayer.addLayer(layer);
  };
  for (const land of campLands) shade(land.geometry, land.kind);
  // State lands where camping is allowed (Utah trust land, Idaho endowment land).
  for (const a of areas) if (a.kind === 'trustUT' || a.kind === 'endowID') shade(a.geometry, a.kind);
  for (const site of campSites) {
    const [lng, lat] = site.geometry.coordinates;
    L.marker([lat, lng], { icon: tentIcon, pane: 'sites', title: site.props.recareaname || 'Dispersed camping' })
      .bindPopup(() => sitePopupHTML(site.props, lat, lng), { maxWidth: 320 })
      .addTo(campLayer);
  }
}

function campPopupHTML(kind, latlng) {
  const c = CAMPING[kind];
  const nav = `https://www.google.com/maps/dir/?api=1&destination=${latlng.lat.toFixed(5)},${latlng.lng.toFixed(5)}`;
  return `<div class="pop">
      <div class="pop-title">${esc(c.title)}</div>
      <ul class="pop-list">${c.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
      <div class="pop-note">Not allowed in campgrounds you’d have to pay for, posted closures, wilderness parking areas, or anywhere signs say no camping. Rules change, so check with the local office.</div>
      <div class="pop-links"><a href="${nav}" target="_blank" rel="noopener">Directions here</a></div>
    </div>`;
}

const stripHTML = (html) => {
  const d = document.createElement('div');
  d.innerHTML = String(html || '');
  return d.textContent.replace(/\s+/g, ' ').trim();
};

function sitePopupHTML(p, lat, lng) {
  const desc = stripHTML(p.recareadescription);
  const short = desc.length > 280 ? desc.slice(0, 277) + '…' : desc;
  const season = p.open_season_start && p.open_season_end ? `${p.open_season_start} – ${p.open_season_end}` : '';
  const status = p.openstatus ? String(p.openstatus).toLowerCase() : '';
  const nav = `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(5)},${lng.toFixed(5)}`;
  return `<div class="pop">
      <div class="pop-title">${esc(p.recareaname || 'Dispersed camping')}</div>
      <div class="pop-sub">Forest Service dispersed camping${p.forestname ? ' · ' + esc(p.forestname) : ''}</div>
      ${status ? `<div class="pop-verdict" style="--c:${status === 'open' ? '#2f9e44' : '#c92a2a'}"><b>Status:</b> ${esc(status)}</div>` : ''}
      ${short ? `<div class="pop-note">${esc(short)}</div>` : ''}
      ${rowsTable([['Season', season], ['Restrictions', stripHTML(p.restrictions)], ['Fees', stripHTML(p.feedescription)]])}
      <div class="pop-links"><a href="${nav}" target="_blank" rel="noopener">Directions here</a>${p.recareaurl ? ` · <a href="${esc(p.recareaurl)}" target="_blank" rel="noopener">Forest Service page</a>` : ''}</div>
    </div>`;
}

function drawAreas() {
  areaLayer.clearLayers();
  if (inIdahoHuntSeason(tripDate())) {
    for (const u of huntUnits) {
      areaLayer.addLayer(L.geoJSON(u.geometry, {
        pane: 'areas', interactive: false,
        style: { color: '#e8590c', weight: 2, dashArray: '10 6', fill: false, opacity: 0.7 },
      }));
    }
  }
  if (!$('src-areas').checked) return;
  for (const a of areas) {
    if (!AREAS[a.kind].shade) continue; // land ownership is used for judging tracks, not shaded
    const style = AREAS[a.kind];
    const layer = L.geoJSON(a.geometry, {
      pane: 'areas',
      style: {
        color: style.color,
        weight: a.kind === 'open' ? 2.5 : 1.5,
        dashArray: a.kind === 'open' ? null : '6 6',
        fillColor: style.color,
        fillOpacity: style.fill,
        opacity: 0.8,
      },
    });
    layer.on('click', (ev) => {
      L.popup({ maxWidth: 320 }).setLatLng(ev.latlng).setContent(areaPopupHTML(a, ev.latlng)).openOn(map);
    });
    areaLayer.addLayer(layer);
  }
}

function draw() {
  drawAreas();
  routeLayer.clearLayers();
  const v = vehicle();
  const date = tripDate();
  const onlyMine = $('onlyMine').checked;
  const counts = {};

  // Work out which area each unofficial track sits in (once per area load).
  for (const t of tracks) {
    if (t.areasVersion !== areasVersion) {
      const pt = midpoint(t.geometry);
      t.area = pt ? areaAt(pt, areas) : null;
      t.areasVersion = areasVersion;
    }
  }

  // Unofficial tracks go underneath official routes; within each, "no" goes first so open sits on top.
  const layerRank = (f) => (f.agency === 'OSM' ? 0 : f.agency.startsWith('UT-') ? 1 : 2);
  const evaluated = [...tracks, ...features]
    .map((f) => ({ f, e: evaluate(f, v, date) }))
    .sort((a, b) => layerRank(a.f) - layerRank(b.f) || STATUS_ORDER[a.e.status] - STATUS_ORDER[b.e.status]);

  for (const { f, e } of evaluated) {
    counts[e.status] = (counts[e.status] || 0) + 1;
    if (onlyMine && ['no', 'rough', 'unknown'].includes(e.status)) continue;
    const unofficial = f.agency === 'OSM';
    const stateData = f.agency.startsWith('UT-');
    const muted = e.status === 'no' || e.status === 'unknown';
    const layer = L.geoJSON(f.geometry, {
      style: {
        color: STATUS[e.status].color,
        weight: f.key === selectedKey ? 7 : unofficial ? 2.5 : stateData ? 3 : f.kind === 'Road' ? 3 : 4,
        opacity: muted ? 0.45 : unofficial ? 0.8 : 0.9,
        dashArray: unofficial ? '2 5' : f.kind === 'Trail' ? '8 5' : null,
        lineCap: 'round',
      },
    });
    layer.on('click', (ev) => {
      selectedKey = f.key;
      L.popup({ maxWidth: 340, autoPanPadding: [20, 20] })
        .setLatLng(ev.latlng)
        .setContent(popupHTML(f, e, v, date, ev.latlng))
        .openOn(map);
    });
    layer.bindTooltip(f.name, { sticky: true, direction: 'top', opacity: 0.9 });
    routeLayer.addLayer(layer);
  }

  const legendItems = $('legend').querySelectorAll('li');
  Object.keys(STATUS).forEach((k, i) => {
    legendItems[i].dataset.count = counts[k] ? counts[k] : '';
  });
}

map.on('popupclose', () => { selectedKey = null; });

// ---------- popup ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (d) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function popupHTML(f, e, v, date, latlng) {
  const s = STATUS[e.status];
  let verdict = s.label;
  if (e.status === 'seasonal' && e.nextOpen) verdict = `Closed now: opens ${fmtDate(e.nextOpen)}`;
  if (e.status === 'open' && e.dates && e.dates !== 'All year') verdict = `Open (${e.dates})`;
  if (e.status === 'open' && e.dates === 'All year') verdict = 'Open all year';

  const head = `
    <div class="pop">
      <div class="pop-title">${esc(f.name)}${f.number ? ` <small>#${esc(f.number)}</small>` : ''}</div>
      <div class="pop-sub">${esc(agencyLabel(f))}${f.unit ? ' · ' + esc(f.unit) : ''}${f.miles ? ` · ${(+f.miles).toFixed(1)} mi` : ''}</div>
      <div class="pop-verdict" style="--c:${s.color}"><b>${esc(v.label.split(' (')[0])}:</b> ${esc(verdict)}</div>
      ${e.reason ? `<div class="pop-note">${esc(e.reason)}</div>` : ''}`;

  const body = f.agency === 'USFS' ? fsTable(f.props, date)
    : f.agency === 'OSM' ? osmTable(f)
      : f.agency === 'UT-TRAIL' ? utTrailTable(f.props)
        : f.agency === 'UT-ROAD' ? utRoadTable(f.props)
          : blmTable(f.props);
  const hunt = huntNote(f, latlng, date);
  const nav = `https://www.google.com/maps/dir/?api=1&destination=${latlng.lat.toFixed(5)},${latlng.lng.toFixed(5)}`;
  const osmLink = f.agency === 'OSM' ? ` · <a href="https://www.openstreetmap.org/query?lat=${latlng.lat.toFixed(5)}&lon=${latlng.lng.toFixed(5)}#map=17/${latlng.lat.toFixed(5)}/${latlng.lng.toFixed(5)}" target="_blank" rel="noopener">Details on OpenStreetMap</a>` : '';
  return `${head}${body}${hunt}
      <div class="pop-links"><a href="${nav}" target="_blank" rel="noopener">Directions here</a>${osmLink}</div>
    </div>`;
}

function rowsTable(rows) {
  rows = rows.filter(([, val]) => val && String(val).trim());
  return rows.length ? `<table class="pop-table"><tbody>${rows.map(([k, val]) => `<tr><td>${k}</td><td colspan="2">${esc(val)}</td></tr>`).join('')}</tbody></table>` : '';
}

function utTrailTable(p) {
  return rowsTable([
    ['Trail system', p.SystemName],
    ['Uses', p.DesignatedUses],
    ['Surface', p.SurfaceType],
    ['Managed by', p.OwnerSteward],
    ['Area', p.RecreationArea],
    ['Restrictions', p.OtherRestrictions],
    ['Notes', p.Comments],
  ]);
}

function utRoadTable(p) {
  const surface = { D: 'Dirt', I: 'Improved (gravel)', N: 'Native', U: 'Unknown', P: 'Paved' }[p.DOT_SRFTYP] || p.DOT_SRFTYP;
  const cls = { B: 'Class B (county road)', D: 'Class D (county backcountry road)' }[p.DOT_CLASS] || p.DOT_CLASS;
  const access = { A: 'Authorized only', F: '4WD / high clearance may be required', G: 'Gated', S: 'Seasonal', T: 'Tunnel' }[p.ACCESSCODE];
  return rowsTable([
    ['Road class', cls],
    ['Surface', surface],
    ['Access', access || (String(p.CARTOCODE) === '16' ? '4WD / high clearance may be required' : '')],
    ['Speed limit', p.SPEED_LMT ? `${p.SPEED_LMT} mph` : ''],
  ]) + '<div class="pop-note">From Utah’s statewide road data (UGRC).</div>';
}

function huntNote(f, latlng, date) {
  if (!huntUnits.length || !inIdahoHuntSeason(date)) return '';
  const pt = [latlng.lng, latlng.lat];
  const unit = huntUnits.find((u) => pointInGeometry(pt, u.geometry));
  if (!unit) return '';
  return `<div class="pop-note pop-warn"><b>${esc(unit.name)}: Idaho motorized hunting rule (Aug 30 – Dec 1).</b>
    If you're hunting big game, you can only use motor vehicles on established roads open to motor traffic
    that a full-size car can drive.</div>`;
}

function osmTable(f) {
  const t = f.props;
  const nice = (s) => String(s || '').replace(/_/g, ' ');
  const rows = [
    ['Surface', nice(t.surface)],
    ['Track grade', t.tracktype && `${t.tracktype.replace('grade', 'Grade ')} (1 = smooth, 5 = rough)`],
    ['Smoothness', nice(t.smoothness)],
    ['4WD only', t['4wd_only']],
    ['Width', t.width || t.est_width ? `${t.width || t.est_width} m` : ''],
    ['Access', [t.access, t.motor_vehicle && `motor vehicles: ${t.motor_vehicle}`].filter(Boolean).join(', ')],
  ].filter(([, val]) => val);
  const area = f.area ? `<div class="pop-note">Land: ${esc(f.area.name)} (${esc(AREAS[f.area.kind].label)})</div>` : '';
  return `${rows.length ? `<table class="pop-table"><tbody>${rows.map(([k, val]) => `<tr><td>${k}</td><td colspan="2">${esc(val)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${area}<div class="pop-note">From OpenStreetMap, a crowd-sourced map. Not an official route, so check signs on the ground.</div>`;
}

function areaPopupHTML(a, latlng) {
  const s = AREAS[a.kind];
  const p = a.props;
  const limits = p.OHV_LMTN_TX || p.RESTRICT_DETAIL || p.DSG_REASON || '';
  const what = {
    open: 'Cross-country travel is allowed. You can drive off-trail anywhere in this area unless signs say otherwise.',
    existing: 'You can drive any existing road or track here, even ones not on an official map. Don’t make new ones.',
    designated: 'Only designated (official) routes are open here.',
    closed: 'No motor vehicles allowed in this area.',
  }[a.kind];
  const nav = `https://www.google.com/maps/dir/?api=1&destination=${latlng.lat.toFixed(5)},${latlng.lng.toFixed(5)}`;
  return `<div class="pop">
      <div class="pop-title">${esc(a.name)}</div>
      <div class="pop-sub">BLM OHV area · ${esc(a.source.state)}${p.ADMU_NM ? ' · ' + esc(p.ADMU_NM) : ''}${p.GIS_ACRES ? ` · ${Math.round(p.GIS_ACRES).toLocaleString()} acres` : ''}</div>
      <div class="pop-verdict" style="--c:${s.color}"><b>${esc(s.label)}</b></div>
      <div class="pop-note">${esc(what)}</div>
      ${limits ? `<div class="pop-note"><b>Limits:</b> ${esc(limits)}</div>` : ''}
      <div class="pop-links"><a href="${nav}" target="_blank" rel="noopener">Directions here</a></div>
    </div>`;
}

function fsTable(p, date) {
  const rows = FS_CLASSES.filter(([k]) => String(p[k] || '').toLowerCase() === 'open').map(([k, label]) => {
    const r = checkDates(p[datesField(k)], date);
    const when = r.yearlong ? 'All year' : r.text;
    const now = r.openNow === true ? '<span class="ok">open</span>' : r.openNow === false ? '<span class="shut">closed</span>' : '';
    return `<tr><td>${label}</td><td>${esc(when)}</td><td>${now}</td></tr>`;
  });
  if (!rows.length) return '<p class="pop-note">No motor vehicle classes listed for this route.</p>';
  const extra = [p.trailclass && `Trail class: ${p.trailclass}`, p.seasonal && `Seasonal: ${p.seasonal}`]
    .filter(Boolean).map(esc).join(' · ');
  return `<table class="pop-table"><thead><tr><th>Allowed</th><th>Dates</th><th>${fmtDate(date)}</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table>${extra ? `<div class="pop-note">${extra}</div>` : ''}`;
}

function blmTable(p) {
  const nice = (s) => String(s || '').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  const rows = [
    ['OHV designation', nice(p.PLAN_OHV_ROUTE_DSGNTN)],
    ['Limit', nice(p.OHV_ROUTE_DSGNTN_LIM)],
    ['Allowed use', p.PLAN_ALLOW_MODE_TRNSPRT],
    ['Surveyed as', nice(p.OBSRVE_ROUTE_USE_CLASS)],
    ['Surface', nice(p.OBSRVE_SRFCE_TYPE)],
    ['Seasonal limits', nice(p.PLAN_SEASON_RSTRCT_CODE)],
  ].filter(([, val]) => val && val !== 'Unk');
  return `<table class="pop-table"><tbody>${rows.map(([k, val]) => `<tr><td>${k}</td><td colspan="2">${esc(val)}</td></tr>`).join('')}</tbody></table>
    <div class="pop-note">BLM doesn’t publish season dates nationally. Check with the local field office.</div>`;
}

// ---------- install as an app ----------
// (The service worker is registered from index.html so it starts even if this file is stale.)
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
let installPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('install').hidden = false;
  $('installHelp').hidden = true;
});

$('install').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $('install').hidden = true;
});

window.addEventListener('appinstalled', () => {
  $('install').hidden = true;
  $('installHelp').hidden = true;
});

// iPhones never fire beforeinstallprompt, so show the manual steps there.
if (!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
  $('installHelp').textContent = 'To install: tap Share, then “Add to Home Screen”.';
  $('installHelp').hidden = false;
}

load();
