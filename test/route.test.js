import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Airspace } from '../src/route.js';
import { haversine, densify, toVec } from '../src/geo.js';

const load = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url)));
const airspace = new Airspace(load('../src/data/airspace.json').airspaces);
const AP = Object.fromEntries(load('../src/data/airports.json').map((a) => [a.iata, a]));
const CARRIERS = load('../src/data/closures.json').carriers;

const square = { id: 'box', name: 'Box', rings: [[[-5, -5], [-5, 5], [5, 5], [5, -5]]] };

test('no closed airspace: the path is the great circle', () => {
  const r = new Airspace([square]).shortestPath([], { lat: 0, lon: -20 }, { lat: 0, lon: 20 });
  assert.equal(r.direct, true);
  assert.ok(Math.abs(r.miles - haversine(0, -20, 0, 20)) < 1e-6);
});

test('a closed box on the great circle forces a detour that clears the box', () => {
  const box = new Airspace([square]);
  const r = box.shortestPath(['box'], { lat: 0, lon: -20 }, { lat: 0, lon: 20 });
  assert.equal(r.ok, true);
  assert.equal(r.direct, false);
  assert.ok(r.miles > haversine(0, -20, 0, 20));
  const poly = box.polys[0].poly;
  for (let i = 0; i < r.path.length - 1; i++) assert.equal(poly.blocks(r.path[i], r.path[i + 1]), false);
  // the shortest way round passes the box's corner: two legs of the triangle (-20,0)-(5,±5)-(20,0)
  const viaCorner = haversine(0, -20, 5, -5) + haversine(5, -5, 5, 5) + haversine(5, 5, 0, 20);
  assert.ok(Math.abs(r.miles - viaCorner) / viaCorner < 0.001);
});

test('detours are the same length in both directions', () => {
  const avoid = CARRIERS.european.avoids;
  for (const [a, b] of [['HEL', 'HND'], ['LHR', 'PEK'], ['FRA', 'ICN']]) {
    const ab = airspace.shortestPath(avoid, AP[a], AP[b]).miles, ba = airspace.shortestPath(avoid, AP[b], AP[a]).miles;
    assert.ok(Math.abs(ab - ba) < 0.5, `${a}-${b}: ${ab} vs ${ba}`);
  }
});

test('European carrier on Helsinki–Tokyo goes round Russia and never enters it', () => {
  const r = airspace.shortestPath(CARRIERS.european.avoids, AP.HEL, AP.HND);
  assert.equal(r.ok, true);
  assert.deepEqual(r.blockedBy, ['Russia']);
  const gc = haversine(AP.HEL.lat, AP.HEL.lon, AP.HND.lat, AP.HND.lon);
  assert.ok(r.miles / gc > 1.25, 'detour is at least a quarter longer');
  const russia = airspace.polys.filter((p) => p.id === 'russia').map((p) => p.poly);
  for (const [lon, lat] of densify(r.path, 0.25)) for (const poly of russia) assert.equal(poly.contains(toVec(lat, lon)), false);
});

test('Chinese carrier on London–Beijing flies the great circle', () => {
  const r = airspace.shortestPath(CARRIERS.chinese.avoids, AP.LHR, AP.PEK);
  assert.equal(r.direct, true);
});

test('Indian carrier on Dubai–Delhi detours around Pakistan', () => {
  const r = airspace.shortestPath(CARRIERS.indian.avoids, AP.DXB, AP.DEL);
  assert.deepEqual(r.blockedBy, ['Pakistan']);
  assert.ok(r.miles > haversine(AP.DXB.lat, AP.DXB.lon, AP.DEL.lat, AP.DEL.lon) * 1.05);
});

test('a destination inside closed airspace is reported, not routed', () => {
  const r = airspace.shortestPath(CARRIERS.european.avoids, AP.LHR, AP.SVO);
  assert.equal(r.ok, false);
  assert.equal(r.inside, 'Russia');
});
