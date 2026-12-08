import { VEHICLES, FS_CLASSES, STATUS, evaluate, datesField, checkDates } from './rules.js';
import { SOURCES, fetchSource } from './sources.js';

const MIN_ZOOM = 10; // below this the boxes get too big for the services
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
L.control.scale({ imperial: true, metric: false }).addTo(map);

const routeLayer = L.layerGroup().addTo(map);
let features = [];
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
$('onlyMine').checked = store.get('onlyMine', false);

const vehicle = () => VEHICLES.find((v) => v.id === vehicleSel.value) || VEHICLES[0];
const tripDate = () => {
  const [y, m, d] = ($('date').value || todayISO()).split('-').map(Number);
  return new Date(y, m - 1, d);
};

$('legend').innerHTML = Object.entries(STATUS)
  .map(([k, s]) => `<li><i style="background:${s.color}"></i>${s.label}</li>`)
  .join('');

vehicleSel.addEventListener('change', () => { store.set('vehicle', vehicleSel.value); draw(); });
$('date').addEventListener('change', draw);
$('onlyMine').addEventListener('change', (e) => { store.set('onlyMine', e.target.checked); draw(); });
for (const g of ['usfs', 'blm']) {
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
    features = [];
    draw();
    return setStatus('Zoom in closer to load trails.');
  }
  const groups = { usfs: $('src-usfs').checked, blm: $('src-blm').checked };
  const active = SOURCES.filter((s) => groups[s.group]);
  if (!active.length) { features = []; draw(); return setStatus('Pick at least one kind of land.'); }

  controller = new AbortController();
  const signal = controller.signal;
  const b = map.getBounds();
  const box = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
  setStatus('Loading trails…');

  const results = await Promise.allSettled(active.map((s) => fetchSource(s, box, map.getZoom(), signal)));
  if (signal.aborted) return;

  const seen = new Set();
  const next = [];
  const errors = [];
  let truncated = false;
  results.forEach((r, i) => {
    if (r.status === 'rejected') { if (r.reason?.name !== 'AbortError') errors.push(active[i].agency); return; }
    truncated ||= r.value.truncated;
    for (const f of r.value.features) if (!seen.has(f.key)) { seen.add(f.key); next.push(f); }
  });
  features = next;
  draw();

  let msg = `${features.length} routes in view.`;
  if (truncated) msg += ' Some were cut off: zoom in to see all.';
  if (errors.length) msg += ` Couldn’t reach ${[...new Set(errors)].join(' and ')} data right now.`;
  setStatus(msg, errors.length > 0 && features.length === 0);
}

// ---------- drawing ----------
function draw() {
  routeLayer.clearLayers();
  const v = vehicle();
  const date = tripDate();
  const onlyMine = $('onlyMine').checked;
  const counts = {};

  // Draw "no" first so open routes sit on top.
  const order = { no: 0, rough: 1, seasonal: 2, check: 3, open: 4 };
  const evaluated = features
    .map((f) => ({ f, e: evaluate(f, v, date) }))
    .sort((a, b) => order[a.e.status] - order[b.e.status]);

  for (const { f, e } of evaluated) {
    counts[e.status] = (counts[e.status] || 0) + 1;
    if (onlyMine && (e.status === 'no' || e.status === 'rough')) continue;
    const muted = e.status === 'no';
    const layer = L.geoJSON(f.geometry, {
      style: {
        color: STATUS[e.status].color,
        weight: f.key === selectedKey ? 7 : f.kind === 'Road' ? 3 : 4,
        opacity: muted ? 0.45 : 0.9,
        dashArray: f.kind === 'Trail' ? '8 5' : null,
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
      <div class="pop-sub">${esc(f.agency)} ${esc(f.kind.toLowerCase())}${f.unit ? ' · ' + esc(f.unit) : ''}${f.miles ? ` · ${(+f.miles).toFixed(1)} mi` : ''}</div>
      <div class="pop-verdict" style="--c:${s.color}"><b>${esc(v.label.split(' (')[0])}:</b> ${esc(verdict)}</div>
      ${e.reason ? `<div class="pop-note">${esc(e.reason)}</div>` : ''}`;

  const body = f.agency === 'USFS' ? fsTable(f.props, date) : blmTable(f.props);
  const nav = `https://www.google.com/maps/dir/?api=1&destination=${latlng.lat.toFixed(5)},${latlng.lng.toFixed(5)}`;
  return `${head}${body}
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
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* app still works without it */ });
}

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
