/* global d3, topojson, geodesic */
// Interactive page: globe, controls and breakdown. All distance logic lives in ../src.

import airportsList from '../src/data/airports.json';
import airspaceData from '../src/data/airspace.json';
import closures from '../src/data/closures.json';
import factors from '../src/data/factors.json';
import land50 from '../src/data/land.json';
import land110 from '../src/data/land-110m.json';
import { Airspace } from '../src/route.js';
import { breakdown, terminalFactor, enrouteFactor, costPerMile } from '../src/model.js';
import { haversine, initialCourse, toLatLon, angle, MI_PER_NM } from '../src/geo.js';

const CRUISE_KT = 480;              // average ground speed, used only for the time readout
const KM_PER_MI = 1.609344;
const $ = (s, r = document) => r.querySelector(s);
const KEYS = ['A', 'B'];

const AP = new Map(airportsList.map((a) => [a.iata, a]));
const airspace = new Airspace(airspaceData.airspaces);
const AIRSPACES = airspaceData.airspaces.map((a) => ({ id: a.id, name: a.name, status: closures.airspaces[a.id] }));
const CARRIERS = closures.carriers;

const PRESETS = [
  { id: 'lhr-pek', from: 'LHR', to: 'PEK', A: 'european', B: 'chinese', title: 'London → Beijing', tag: 'Russia',
    note: 'Same route, two rulebooks. The European carrier has to go round Russia; the Chinese carrier flies straight over it.' },
  { id: 'hel-hnd', from: 'HEL', to: 'HND', A: 'european', B: 'none', title: 'Helsinki → Tokyo', tag: 'Russia',
    note: 'Before 2022 this was the short way from Europe to Japan. Carrier B shows that baseline.' },
  { id: 'dxb-del', from: 'DXB', to: 'DEL', A: 'indian', B: 'gulf', title: 'Dubai → Delhi', tag: 'Pakistan',
    note: 'Indian aircraft may not enter Pakistan’s airspace (ban extended to 23 Dec 2026). A Gulf carrier flies straight.' },
  { id: 'del-lhr', from: 'DEL', to: 'LHR', A: 'indian', B: 'european', title: 'Delhi → London', tag: 'Two detours',
    note: 'Both carriers detour, round different airspace, and end up within a few dozen miles of each other.' },
  { id: 'jfk-lhr', from: 'JFK', to: 'LHR', A: 'european', B: 'none', title: 'New York → London', tag: 'Holding',
    note: 'Nothing is closed on the way. Most of the gap is the queue to land at Heathrow.' },
  { id: 'lhr-fra', from: 'LHR', to: 'FRA', A: 'european', B: 'none', title: 'London → Frankfurt', tag: 'Short haul',
    note: 'On a short hop the fixed en-route and arrival penalties are a larger share of the trip.' },
];

/* ---------------------------------------------------------------- state */

const state = {
  from: 'LHR', to: 'PEK', preset: 'lhr-pek',
  A: { type: 'european', avoids: new Set(CARRIERS.european.avoids) },
  B: { type: 'chinese', avoids: new Set(CARRIERS.chinese.avoids) },
  enroutePct: 3, holdMinutes: 2.3, holdSpeedKt: factors.holdSpeedKt.value,
  fares: { A: 1000, B: 1000 },
  unit: 'mi',
  touched: false,
};
let results = null;

const sourced = () => {
  const from = AP.get(state.from), to = AP.get(state.to);
  return { en: enrouteFactor(from, to, factors), hold: terminalFactor(to, factors) };
};
function applySourced() {
  const { en, hold } = sourced();
  state.enroutePct = en.pct;
  state.holdMinutes = hold.minutes;
  state.holdSpeedKt = factors.holdSpeedKt.value;
  state.touched = false;
}

/* ---------------------------------------------------------------- formatting */

const conv = (mi) => (state.unit === 'km' ? mi * KM_PER_MI : state.unit === 'nm' ? mi / MI_PER_NM : mi);
const unitLabel = () => ({ mi: 'mi', km: 'km', nm: 'NM' })[state.unit];
const fmt = (n, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const dist = (mi, d = 0) => `${fmt(conv(mi), d)} ${unitLabel()}`;
const pct = (x, d = 1) => `${x >= 0 ? '+' : '−'}${fmt(Math.abs(x), d)}%`;
const money = (x, d = 3) => `$${fmt(x, d)}`;
const hm = (h) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
const dms = (v, pos, neg, w) => {
  const a = Math.abs(v), d = Math.floor(a), m = Math.round((a - d) * 60);
  const [dd, mm] = m === 60 ? [d + 1, 0] : [d, m];
  return `${String(dd).padStart(w, '0')}°${String(mm).padStart(2, '0')}′${v >= 0 ? pos : neg}`;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const apLabel = (a) => `${a.iata} · ${a.name}, ${a.city || ''} (${a.country})`;

/* ---------------------------------------------------------------- compute */

function compute() {
  const from = AP.get(state.from), to = AP.get(state.to);
  if (state.from === state.to) return null;
  const common = { from, to, airspace, enroutePct: state.enroutePct, holdMinutes: state.holdMinutes, holdSpeedKt: state.holdSpeedKt };
  const r = {};
  for (const k of KEYS) r[k] = breakdown({ ...common, avoids: [...state[k].avoids] });
  const g = geodesic.Geodesic.WGS84.Inverse(from.lat, from.lon, to.lat, to.lon);
  r.ellipsoid = g.s12 / 1609.344;
  r.from = from; r.to = to;
  return r;
}

/* ---------------------------------------------------------------- controls */

function buildControls() {
  // presets
  const chips = $('#presets');
  chips.innerHTML = PRESETS.map((p) => `<button class="chip" type="button" data-id="${p.id}" aria-pressed="false">${esc(p.title)}<small>${esc(p.tag)}</small></button>`).join('');
  chips.addEventListener('click', (e) => { const b = e.target.closest('.chip'); if (b) loadPreset(b.dataset.id); });

  // airports
  $('#airportList').innerHTML = airportsList.map((a) => `<option value="${esc(apLabel(a))}"></option>`).join('');
  for (const id of ['from', 'to']) {
    const el = $('#' + id);
    const commit = () => {
      const code = (el.value.match(/^\s*([A-Za-z]{3})\b/) || [])[1]?.toUpperCase();
      if (code && AP.has(code)) {
        el.classList.remove('bad');
        if (state[id] !== code) { state[id] = code; state.preset = null; applySourced(); update({ refit: true }); }
        else syncRouteInputs();
      } else { el.classList.add('bad'); }
    };
    el.addEventListener('change', commit);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
    el.addEventListener('focus', () => el.select());
    el.addEventListener('blur', () => { if (!el.classList.contains('bad')) syncRouteInputs(); });
  }
  $('#swap').addEventListener('click', () => { [state.from, state.to] = [state.to, state.from]; state.preset = null; applySourced(); update({ refit: true }); });

  // carriers
  for (const k of KEYS) {
    const box = $(`.carrier[data-k="${k}"]`);
    const sel = box.querySelector('[data-role="type"]');
    sel.innerHTML = Object.entries(CARRIERS).map(([id, c]) => `<option value="${id}">${esc(c.label)}</option>`).join('') + '<option value="custom">Custom</option>';
    sel.addEventListener('change', () => {
      if (sel.value === 'custom') return;
      state[k].type = sel.value; state[k].avoids = new Set(CARRIERS[sel.value].avoids); state.preset = null; update();
    });
    const av = box.querySelector('[data-role="avoid"]');
    av.innerHTML = AIRSPACES.map((a) => `<label title="${esc(a.status.status)}"><input type="checkbox" value="${a.id}">${esc(a.name)}</label>`).join('');
    av.addEventListener('change', (e) => {
      const id = e.target.value;
      e.target.checked ? state[k].avoids.add(id) : state[k].avoids.delete(id);
      const match = Object.entries(CARRIERS).find(([, c]) => c.avoids.length === state[k].avoids.size && c.avoids.every((x) => state[k].avoids.has(x)));
      state[k].type = match ? match[0] : 'custom'; state.preset = null; update();
    });
  }

  // sliders
  const bind = (id, key) => $('#' + id).addEventListener('input', (e) => { state[key] = +e.target.value; state.touched = true; update({ light: true }); });
  bind('enroute', 'enroutePct'); bind('hold', 'holdMinutes'); bind('speed', 'holdSpeedKt');
  $('#reset').addEventListener('click', () => { applySourced(); update({ light: true }); });

  // units
  $('#units').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.unit = b.dataset.u;
    for (const x of $('#units').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    update({ light: true });
  });

  // fares
  for (const k of KEYS) $('#fare' + k).addEventListener('input', (e) => { const v = +e.target.value; if (v > 0) { state.fares[k] = v; renderCpm(); } });

  // status table
  $('#status').innerHTML = '<thead><tr><th>Airspace</th><th>Status</th></tr></thead><tbody>' + AIRSPACES.map((a) =>
    `<tr><td>${esc(a.name)}</td><td>${esc(a.status.status)} <a href="${esc(a.status.url)}" target="_blank" rel="noopener">${esc(a.status.source)}</a></td></tr>`).join('') + '</tbody>';
}

function loadPreset(id) {
  const p = PRESETS.find((x) => x.id === id);
  state.preset = id; state.from = p.from; state.to = p.to;
  for (const k of KEYS) { state[k].type = p[k]; state[k].avoids = new Set(CARRIERS[p[k]].avoids); }
  applySourced();
  update({ refit: true });
}

function syncRouteInputs() {
  for (const id of ['from', 'to']) {
    const a = AP.get(state[id]);
    const el = $('#' + id);
    if (document.activeElement !== el) el.value = a.iata;
    el.classList.remove('bad');
    $('#' + id + 'Name').textContent = `${a.name}, ${a.country}`;
  }
}

function syncControls() {
  for (const b of $('#presets').children) b.setAttribute('aria-pressed', String(b.dataset.id === state.preset));
  const p = PRESETS.find((x) => x.id === state.preset);
  $('#presetNote').textContent = p ? p.note : 'Custom route. Pick an example above to reset.';
  syncRouteInputs();
  for (const k of KEYS) {
    const box = $(`.carrier[data-k="${k}"]`);
    box.querySelector('[data-role="type"]').value = state[k].type;
    for (const cb of box.querySelectorAll('input[type="checkbox"]')) cb.checked = state[k].avoids.has(cb.value);
  }
  const { en, hold } = sourced();
  $('#enroute').value = state.enroutePct; $('#enrouteOut').textContent = `${fmt(state.enroutePct, 2)}%`;
  $('#hold').value = state.holdMinutes; $('#holdOut').textContent = `${fmt(state.holdMinutes, 2)} min`;
  $('#speed').value = state.holdSpeedKt; $('#speedOut').textContent = `${state.holdSpeedKt} kt`;
  const src = (el, f, text) => {
    el.className = 'src' + (f.url ? '' : ' assumed');
    el.innerHTML = f.url ? `${esc(text)} · <a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.source)}</a>` : esc(f.source.replace(/^Assumption:\s*/, ''));
  };
  src($('#enrouteSrc'), en, `Published: ${fmt(en.pct, 2)}% (${en.label})`);
  src($('#holdSrc'), hold, `Published: ${fmt(hold.minutes, 2)} min at ${state.to} (${hold.label})`);
  src($('#speedSrc'), { url: null, source: factors.holdSpeedKt.source }, '');
  const isSourced = Math.abs(state.enroutePct - en.pct) < 1e-9 && Math.abs(state.holdMinutes - hold.minutes) < 1e-9 && state.holdSpeedKt === factors.holdSpeedKt.value;
  $('#reset').hidden = isSourced;
}

/* ---------------------------------------------------------------- results */

function renderResults() {
  const r = results;
  const head = $('#headline'), rl = $('#routeLine');
  if (!r) {
    head.innerHTML = '<div class="stat gc"><span class="label">Route</span><b>—</b><em>Origin and destination are the same airport.</em></div>';
    $('#bars').innerHTML = ''; $('#breakdown').innerHTML = ''; $('#ellipsoid').textContent = ''; rl.textContent = '';
    renderCpm(); return;
  }
  const { from, to } = r;
  const crs = initialCourse(from.lat, from.lon, to.lat, to.lon);
  rl.innerHTML = `<span>${from.iata} ${dms(from.lat, 'N', 'S', 2)} ${dms(from.lon, 'E', 'W', 3)}</span><span>${to.iata} ${dms(to.lat, 'N', 'S', 2)} ${dms(to.lon, 'E', 'W', 3)}</span><span>Initial true course ${String(Math.round(crs) % 360).padStart(3, '0')}°</span>`;

  const gc = r.A.greatCircle;
  const stat = (k) => {
    const b = r[k];
    if (!b.ok) return `<div class="stat ${k.toLowerCase()}"><span class="label">Carrier ${k} flies</span><b>No route</b><em>${esc(b.reason)}</em></div>`;
    return `<div class="stat ${k.toLowerCase()}"><span class="label">Carrier ${k} flies</span><b>${dist(b.flown)}</b><em>${pct(b.overPct)} over the great circle</em></div>`;
  };
  head.innerHTML = `<div class="stat gc"><span class="label">Ticketed great circle</span><b>${dist(gc)}</b><em>${from.iata} → ${to.iata}, the same for both</em></div>${stat('A')}${stat('B')}`;

  // bars
  const max = Math.max(...KEYS.map((k) => (r[k].ok ? r[k].flown : gc)));
  $('#bars').innerHTML = KEYS.map((k) => {
    const b = r[k];
    if (!b.ok) return `<div class="bar-row ${k.toLowerCase()}"><span class="who">${k}</span><span class="small">No route: ${esc(b.reason)}</span></div>`;
    const w = (x) => `${(x / max) * 100}%`;
    const t = `Great circle ${dist(b.greatCircle)}, detour ${dist(b.detour)}, en-route ${dist(b.enroute)}, holding ${dist(b.terminal)}`;
    return `<div class="bar-row ${k.toLowerCase()}" title="${t}"><span class="who">${k}</span><div class="bar" role="img" aria-label="${t}"><i class="g" style="width:${w(b.greatCircle)}"></i><i class="d" style="width:${w(b.detour)}"></i><i class="e" style="width:${w(b.enroute)}"></i><i class="h" style="width:${w(b.terminal)}"></i></div></div>`;
  }).join('');

  // table
  const cell = (k, f, d = 0) => (r[k].ok ? `<td class="n">${f(r[k], d)}</td>` : '<td class="n">—</td>');
  const row = (label, f, cls = '', note = '') => `<tr class="${cls}"><td>${label}${note ? `<span class="note">${note}</span>` : ''}</td>${KEYS.map((k) => cell(k, f)).join('')}</tr>`;
  const hrs = (b) => (b.route.miles * (1 + state.enroutePct / 100)) / (CRUISE_KT * MI_PER_NM) + state.holdMinutes / 60;
  $('#breakdown').innerHTML = `<thead><tr><th></th><th class="n a">Carrier A</th><th class="n b">Carrier B</th></tr></thead><tbody>
    ${row('Great circle', (b) => dist(b.greatCircle), '', 'What the ticket covers')}
    ${row('Closed-airspace detour', (b) => (b.detour ? '+' + dist(b.detour) : dist(0)), '', 'Shortest way round, a lower bound')}
    ${row(`En-route extension`, (b) => '+' + dist(b.enroute), '', `${fmt(state.enroutePct, 2)}% of the path flown`)}
    ${row('Arrival holding', (b) => '+' + dist(b.terminal), '', `${fmt(state.holdMinutes, 2)} min at ${state.holdSpeedKt} kt`)}
    ${row('Estimated flown', (b) => dist(b.flown), 'total')}
    ${row('Over the great circle', (b) => pct(b.overPct), 'sub')}
    ${row('Time airborne', (b) => hm(hrs(b)), 'sub', `At ${CRUISE_KT} kt average, holding included`)}
    <tr class="sub"><td>Direct line crosses</td>${KEYS.map((k) => `<td class="n">${r[k].ok ? (r[k].blockedBy.length ? esc(r[k].blockedBy.join(', ')) : 'nothing closed') : '—'}</td>`).join('')}</tr>
  </tbody>`;

  const gap = (gc / r.ellipsoid - 1) * 100;
  $('#ellipsoid').innerHTML = `On the WGS-84 ellipsoid the great circle is <span class="mono">${dist(r.ellipsoid, 1)}</span>; the sphere above differs by <span class="mono">${pct(gap, 2)}</span>.`;

  for (const k of KEYS) {
    const b = r[k], el = $(`.carrier[data-k="${k}"] [data-role="crosses"]`);
    el.textContent = !b.ok ? b.reason : b.route.direct ? 'Flies the great circle.' : `Detours round ${b.blockedBy.join(', ')}: ${pct((b.route.miles / b.greatCircle - 1) * 100)} on the path.`;
  }
  renderCpm();
}

function renderCpm() {
  const r = results, t = $('#cpm'), v = $('#verdict');
  if (!r || !r.A.ok || !r.B.ok) {
    t.innerHTML = ''; v.className = 'verdict';
    v.textContent = r ? 'Both carriers need a route to compare cost per mile.' : '';
    return;
  }
  const per = state.unit === 'km' ? 'km' : state.unit === 'nm' ? 'NM' : 'mile';
  const c = (fare, mi) => costPerMile(fare, conv(mi));
  const f = { A: c(state.fares.A, r.A.flown), B: c(state.fares.B, r.B.flown) };
  const g = { A: c(state.fares.A, r.A.greatCircle), B: c(state.fares.B, r.B.greatCircle) };
  t.innerHTML = `<thead><tr><th></th><th class="n a">Carrier A</th><th class="n b">Carrier B</th></tr></thead><tbody>
    <tr><td>Per flown ${per}<span class="note">Rewards the longer path</span></td><td class="n">${money(f.A)}</td><td class="n">${money(f.B)}</td></tr>
    <tr class="total"><td>Per great-circle ${per}<span class="note">Same denominator for both</span></td><td class="n">${money(g.A)}</td><td class="n">${money(g.B)}</td></tr>
  </tbody>`;

  const cheap = (o) => (Math.abs(o.A - o.B) / Math.max(o.A, o.B) < 0.0005 ? null : o.A < o.B ? 'A' : 'B');
  const cf = cheap(f), cg = cheap(g);
  const by = (o, w) => fmt((1 - o[w] / o[w === 'A' ? 'B' : 'A']) * 100, 1);
  const longer = r.A.flown > r.B.flown ? 'A' : 'B', shorter = longer === 'A' ? 'B' : 'A';
  const breakEven = state.fares[shorter] * (r[longer].flown / r[shorter].flown);
  const sameFlown = Math.abs(r.A.flown - r.B.flown) < 0.5;
  let html, flag = false;
  if (sameFlown) {
    html = `Both carriers fly the same distance here, so the two measures agree${cg ? `: carrier <strong>${cg}</strong> is ${by(g, cg)}% cheaper per ${per}` : ''}. The basis matters once one of them has to detour.`;
  } else if (!cg) {
    flag = true;
    html = `<strong>Same price for the same trip</strong>, yet per flown ${per} carrier <strong>${cf}</strong> looks ${by(f, cf)}% cheaper, only because it flies further.`;
  } else if (!cf) {
    flag = true;
    html = `Per flown ${per} the two look the same, but per great-circle ${per} carrier <strong>${cg}</strong> is ${by(g, cg)}% cheaper.`;
  } else if (cf !== cg) {
    flag = true;
    html = `<strong>The ranking flips.</strong> Per flown ${per}, carrier <strong>${cf}</strong> looks ${by(f, cf)}% cheaper. Per great-circle ${per}, carrier <strong>${cg}</strong> is ${by(g, cg)}% cheaper. A flown-mile KPI would steer travellers to the dearer trip.`;
  } else {
    html = `Both measures pick carrier <strong>${cg}</strong>, but per flown ${per} the gap is ${by(f, cf)}% instead of ${by(g, cg)}%.`;
  }
  if (!sameFlown) html += ` Carrier ${longer} flies ${fmt((r[longer].flown / r[shorter].flown - 1) * 100, 1)}% further, so it could charge up to <span class="mono">$${fmt(breakEven, 0)}</span> against ${shorter}'s $${fmt(state.fares[shorter], 0)} and still look no dearer per flown ${per}.`;
  v.className = 'verdict' + (flag ? ' flip' : '');
  v.innerHTML = html;
}

/* ---------------------------------------------------------------- globe */

const canvas = $('#globe'), box = $('#globeBox'), ctx = canvas.getContext('2d');
const proj = d3.geoOrthographic().clipAngle(90).precision(0.4).rotate([-60, -45, 0]);
const geo = d3.geoPath(proj, ctx);
const LAND = { fine: topojson.feature(land50, land50.objects.land), coarse: topojson.feature(land110, land110.objects.land) };
const GRAT = d3.geoGraticule().step([15, 15])();
const AIR = airspaceData.airspaces.map((a) => {
  const feature = { type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: a.rings.map((r) => [[...r, r[0]]]) } };
  const biggest = a.rings.reduce((m, r) => (r.length > m.length ? r : m), a.rings[0]);
  return { id: a.id, name: a.name, feature, label: d3.geoCentroid({ type: 'Polygon', coordinates: [[...biggest, biggest[0]]] }) };
});
const view = { w: 0, h: 0, dpr: 1, base: 1, k: 1 };
let colors = {}, patterns = {}, moving = false, flight = null, frame = 0;

function readColors() {
  const cs = getComputedStyle(document.documentElement), g = (n) => cs.getPropertyValue(n).trim();
  colors = Object.fromEntries(['bg', 'panel', 'ink', 'muted', 'faint', 'rule', 'ocean', 'land', 'coast', 'grat', 'a', 'b', 'closed', 'closed-fill', 'halo'].map((n) => [n, g('--' + n)]));
  patterns = { A: hatch(colors.a, 1), B: hatch(colors.b, -1) };
}
function hatch(color, dir) {
  const s = 8, d = view.dpr, c = document.createElement('canvas');
  c.width = c.height = s * d;
  const x = c.getContext('2d');
  x.strokeStyle = color; x.lineWidth = 1.1 * d; x.globalAlpha = 0.6;
  x.beginPath();
  for (const o of [-s, 0, s]) {
    if (dir > 0) { x.moveTo((o) * d, s * d); x.lineTo((o + s) * d, 0); } else { x.moveTo(o * d, 0); x.lineTo((o + s) * d, s * d); }
  }
  x.stroke();
  const p = ctx.createPattern(c, 'repeat');
  if (p.setTransform) p.setTransform(new DOMMatrix().scale(1 / d));
  return p;
}

function resize() {
  const r = box.getBoundingClientRect();
  view.w = r.width; view.h = r.height; view.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = Math.round(view.w * view.dpr); canvas.height = Math.round(view.h * view.dpr);
  view.base = Math.min(view.w, view.h) / 2 - 10;
  proj.translate([view.w / 2, view.h / 2]).scale(view.base * view.k);
  readColors();
  draw();
}

const centre = () => [-proj.rotate()[0], -proj.rotate()[1]];
const visible = (p) => d3.geoDistance(p, centre()) < Math.PI / 2 - 0.01;

function pathCoords(k) {
  const b = results?.[k];
  return b?.ok ? b.route.path.map((v) => { const [la, lo] = toLatLon(v); return [lo, la]; }) : null;
}

function draw() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(paint);
}

function paint() {
  const c = ctx, W = view.w, H = view.h;
  c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  const fast = moving || !!flight;

  c.beginPath(); geo({ type: 'Sphere' }); c.fillStyle = colors.ocean; c.fill();
  c.beginPath(); geo(GRAT); c.strokeStyle = colors.grat; c.lineWidth = 1; c.stroke();
  c.beginPath(); geo(fast ? LAND.coarse : LAND.fine); c.fillStyle = colors.land; c.fill();
  c.strokeStyle = colors.coast; c.lineWidth = 0.6; c.stroke();

  // airspace
  for (const a of AIR) {
    const inA = state.A.avoids.has(a.id), inB = state.B.avoids.has(a.id);
    c.beginPath(); geo(a.feature);
    if (inA || inB) {
      c.fillStyle = colors['closed-fill']; c.fill();
      if (inA) { c.fillStyle = patterns.A; c.fill(); }
      if (inB) { c.fillStyle = patterns.B; c.fill(); }
      c.setLineDash([]); c.strokeStyle = colors.closed; c.lineWidth = 1.2; c.stroke();
    } else {
      c.setLineDash([3, 3]); c.strokeStyle = colors.faint; c.lineWidth = 0.8; c.stroke(); c.setLineDash([]);
    }
  }

  const r = results;
  if (r) {
    const A = [r.from.lon, r.from.lat], B = [r.to.lon, r.to.lat];
    // great circle
    c.beginPath(); geo({ type: 'LineString', coordinates: [A, B] });
    c.setLineDash([6, 5]); c.strokeStyle = colors.ink; c.lineWidth = 1.6; c.stroke(); c.setLineDash([]);
    // carrier paths: B wide underneath, A narrower on top, so overlapping paths still show both
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const [k, w] of [['B', 5], ['A', 2.6]]) {
      const co = pathCoords(k); if (!co) continue;
      c.beginPath(); geo({ type: 'LineString', coordinates: co }); c.strokeStyle = colors[k.toLowerCase()]; c.lineWidth = w; c.stroke();
    }
    // holding pattern at the destination, schematic
    if (state.holdMinutes > 0 && visible(B)) {
      const [x, y] = proj(B);
      racetrack(c, x, y, Math.min(1.6, 0.55 + state.holdMinutes / 8), W);
    }
    // airports
    for (const [p, code] of [[A, r.from.iata], [B, r.to.iata]]) {
      if (!visible(p)) continue;
      const [x, y] = proj(p);
      c.beginPath(); c.arc(x, y, 4.5, 0, 2 * Math.PI); c.fillStyle = colors.panel; c.fill(); c.lineWidth = 2; c.strokeStyle = colors.ink; c.stroke();
      text(c, code, x + 8, y + 16, 'bold 12px "B612 Mono", ui-monospace, monospace', colors.ink);
    }
  }

  // airspace labels
  for (const a of AIR) {
    if (!visible(a.label)) continue;
    const closed = state.A.avoids.has(a.id) || state.B.avoids.has(a.id);
    const [x, y] = proj(a.label);
    text(c, a.name.toUpperCase(), x, y, '700 10px "B612", system-ui, sans-serif', closed ? colors.closed : colors.muted, 'center');
  }

  // aircraft
  if (flight) for (const f of flight.items) {
    const p = f.pos; if (!p || !visible(p)) continue;
    const [x, y] = proj(p);
    c.beginPath(); c.arc(x, y, 6, 0, 2 * Math.PI); c.fillStyle = colors[f.k.toLowerCase()]; c.fill();
    c.lineWidth = 2; c.strokeStyle = colors.panel; c.stroke();
  }

  c.beginPath(); geo({ type: 'Sphere' }); c.strokeStyle = colors.rule; c.lineWidth = 1; c.stroke();
}

function text(c, s, x, y, font, color, align = 'left') {
  c.font = font; c.textAlign = align; c.textBaseline = 'middle';
  c.lineWidth = 3.5; c.strokeStyle = colors.halo; c.lineJoin = 'round'; c.strokeText(s, x, y);
  c.fillStyle = color; c.fillText(s, x, y);
}

function racetrack(c, ax, ay, s, W) {
  const r = 5 * s, l = 12 * s, label = `HOLD ${fmt(state.holdMinutes, 1)} MIN`;
  c.font = '700 10px "B612", system-ui, sans-serif';
  const need = 16 + l + 2 * r + 6 + c.measureText(label).width;
  const left = ax + need > W - 8;                       // flip to the left of the airport near the right edge
  const x = left ? ax - 16 - l / 2 - r : ax + 16 + l / 2 + r, y = ay - 16;
  c.beginPath();
  c.moveTo(x - l / 2, y - r); c.lineTo(x + l / 2, y - r);
  c.arc(x + l / 2, y, r, -Math.PI / 2, Math.PI / 2);
  c.lineTo(x - l / 2, y + r);
  c.arc(x - l / 2, y, r, Math.PI / 2, (3 * Math.PI) / 2);
  c.lineWidth = 1.6; c.strokeStyle = colors.ink; c.setLineDash([]); c.stroke();
  if (left) text(c, label, x - l / 2 - r - 6, y, '700 10px "B612", system-ui, sans-serif', colors.ink, 'right');
  else text(c, label, x + l / 2 + r + 6, y, '700 10px "B612", system-ui, sans-serif', colors.ink);
}

/* zoom and drag: d3.zoom gives one gesture model for mouse, wheel and touch */
let last = d3.zoomIdentity, programmatic = false;
const zoom = d3.zoom().scaleExtent([0.8, 12])
  .on('start', () => { moving = true; stopTransition(); })
  .on('zoom', (e) => {
    const t = e.transform;
    if (!programmatic) {
      if (t.k !== last.k) view.k = t.k;
      else {
        const [l, p, g] = proj.rotate(), s = 57.2958 / proj.scale();
        proj.rotate([l + (t.x - last.x) * s, Math.max(-89, Math.min(89, p - (t.y - last.y) * s)), g]);
      }
      proj.scale(view.base * view.k);
      $('#hint').hidden = true;
    }
    last = t; draw();
  })
  .on('end', () => { moving = false; draw(); });
d3.select(canvas).call(zoom).on('dblclick.zoom', null);
function setK(k) { programmatic = true; d3.select(canvas).call(zoom.transform, d3.zoomIdentity.scale(k)); programmatic = false; view.k = k; }

/* fit the view to the route and animate there */
let transition = null;
function stopTransition() { if (transition) { transition.stop(); transition = null; moving = false; } }
function fitTarget() {
  const r = results; if (!r) return null;
  const pts = [[r.from.lon, r.from.lat], [r.to.lon, r.to.lat]];
  for (const k of KEYS) { const co = pathCoords(k); if (co) pts.push(...co); }
  // add points along the great circle and along each leg, so the centre sits on the drawn lines
  const dense = [];
  const add = (co) => { for (let i = 0; i < co.length - 1; i++) { const it = d3.geoInterpolate(co[i], co[i + 1]); for (let s = 0; s <= 8; s++) dense.push(it(s / 8)); } };
  add([pts[0], pts[1]]); for (const k of KEYS) { const co = pathCoords(k); if (co) add(co); }
  let x = 0, y = 0, z = 0;
  for (const [lo, la] of dense) { const L = la * Math.PI / 180, O = lo * Math.PI / 180; x += Math.cos(L) * Math.cos(O); y += Math.cos(L) * Math.sin(O); z += Math.sin(L); }
  const c = [Math.atan2(y, x) * 180 / Math.PI, Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI];
  const th = Math.max(...dense.map((p) => d3.geoDistance(p, c)));
  const need = Math.min(Math.PI / 2, th * 1.18 + 0.03);
  const k = Math.max(1, Math.min(9, 0.92 / Math.sin(need)));
  return { rotate: [-c[0], -c[1], 0], k };
}
function refit(animate = true) {
  const t = fitTarget(); if (!t) return;
  stopTransition();
  const r0 = proj.rotate(), k0 = view.k;
  const dl = ((t.rotate[0] - r0[0] + 540) % 360) - 180;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!animate || reduce) { proj.rotate(t.rotate); setK(t.k); proj.scale(view.base * view.k); draw(); return; }
  moving = true;
  transition = d3.timer((ms) => {
    const u = Math.min(1, ms / 1100), e = d3.easeCubicInOut(u);
    proj.rotate([r0[0] + dl * e, r0[1] + (t.rotate[1] - r0[1]) * e, 0]);
    view.k = k0 * Math.pow(t.k / k0, e); proj.scale(view.base * view.k);
    paint();
    if (u === 1) { transition.stop(); transition = null; moving = false; setK(t.k); draw(); }
  });
}

/* fly both carriers at the same ground speed */
function fly() {
  const r = results; if (!r) return;
  if (flight) { endFlight(); return; }
  const items = KEYS.filter((k) => r[k].ok).map((k) => {
    const co = pathCoords(k), seg = [];
    for (let i = 0; i < co.length - 1; i++) seg.push({ it: d3.geoInterpolate(co[i], co[i + 1]), len: d3.geoDistance(co[i], co[i + 1]) });
    const total = seg.reduce((s, x) => s + x.len, 0);
    const hours = (r[k].route.miles * (1 + state.enroutePct / 100)) / (CRUISE_KT * MI_PER_NM) + state.holdMinutes / 60;
    return { k, seg, total, hours, pos: co[0] };
  });
  if (!items.length) return;
  const maxH = Math.max(...items.map((i) => i.hours));
  const dur = Math.max(4000, Math.min(9000, maxH * 700));
  const clock = $('#clock');
  clock.hidden = false; $('#hint').hidden = true;
  $('#fly').textContent = '■ Stop';
  const tm = d3.timer((ms) => {
    const h = Math.min(1, ms / dur) * maxH;
    for (const f of items) {
      let d = Math.min(1, h / f.hours) * f.total;
      for (const s of f.seg) { if (d <= s.len || s === f.seg[f.seg.length - 1]) { f.pos = s.it(s.len ? Math.min(1, d / s.len) : 1); break; } d -= s.len; }
      f.done = h >= f.hours;
    }
    clock.innerHTML = `<span>Elapsed ${hm(h)}</span>` + items.map((f) => `<span class="${f.k.toLowerCase()}">${f.k}: ${f.done ? `landed after ${hm(f.hours)}` : 'en route'}</span>`).join('');
    paint();
    if (ms >= dur) {
      tm.stop();
      if (items.length === 2) {
        const [x, y] = items[0].hours > items[1].hours ? items : [items[1], items[0]];
        const gap = x.hours - y.hours;
        clock.innerHTML += gap * 60 >= 1 ? `<span>${x.k} lands ${hm(gap)} after ${y.k}</span>` : '<span>Both land together</span>';
      }
      flight.timer = null;
      setTimeout(() => { if (flight && !flight.timer) endFlight(); }, 6000);
    }
  });
  flight = { items, timer: tm };
}
function endFlight() {
  if (flight?.timer) flight.timer.stop();
  flight = null; $('#clock').hidden = true; $('#fly').textContent = '▶ Fly both'; draw();
}

$('#fly').addEventListener('click', fly);
$('#recentre').addEventListener('click', () => refit(true));
$('#zoomIn').addEventListener('click', () => { setK(Math.min(12, view.k * 1.4)); proj.scale(view.base * view.k); draw(); });
$('#zoomOut').addEventListener('click', () => { setK(Math.max(0.8, view.k / 1.4)); proj.scale(view.base * view.k); draw(); });

/* ---------------------------------------------------------------- map message, sanity note */

function renderMapMsg() {
  const el = $('#mapMsg'), r = results;
  const bad = r ? KEYS.filter((k) => !r[k].ok).map((k) => `Carrier ${k}: ${r[k].reason}.`) : [];
  el.hidden = !bad.length; el.textContent = bad.join(' ');
}

function renderSanity() {
  const hel = AP.get('HEL'), hnd = AP.get('HND');
  const eu = airspace.shortestPath(CARRIERS.european.avoids, hel, hnd);
  const gc = haversine(hel.lat, hel.lon, hnd.lat, hnd.lon);
  const extra = eu.miles - gc, h = extra / (CRUISE_KT * MI_PER_NM);
  $('#sanity').innerHTML = `Helsinki → Tokyo Haneda for a carrier that avoids Russia: the model's detour is ${fmt(extra)} mi (${pct((eu.miles / gc - 1) * 100)}), about ${hm(h)} at ${CRUISE_KT} kt. Finnair says its flights to Japan now take two to four hours longer than before the closure (<a href="https://www.finnair.com/fi-en/bluewings/world-of-finnair/avoiding-russian-airspace--from-a-shortcut-to-a-detour-2553806" target="_blank" rel="noopener">Finnair, 8 Apr 2026</a>).`;
}

/* ---------------------------------------------------------------- update loop */

function update({ refit: doRefit = false, light = false } = {}) {
  if (flight) endFlight();
  results = compute();
  syncControls();
  renderResults();
  renderMapMsg();
  draw();
  if (doRefit && !light) refit(true);
}

function watchTheme() {
  const redo = () => { readColors(); draw(); };
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redo);
  new MutationObserver(redo).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
}

buildControls();
applySourced();
results = compute();
new ResizeObserver(() => resize()).observe(box);
resize();
update();
refit(false);
renderSanity();
watchTheme();
if (document.fonts) document.fonts.ready.then(() => draw());
