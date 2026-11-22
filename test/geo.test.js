import test from 'node:test';
import assert from 'node:assert/strict';
import geodesic from 'geographiclib-geodesic';
import { haversine, toVec, angle, arcsCross, SphericalPolygon, slerp, initialCourse, R_MI } from '../src/geo.js';

const WGS84 = geodesic.Geodesic.WGS84;
const ellipsoidMiles = (a, b, c, d) => WGS84.Inverse(a, b, c, d).s12 / 1609.344;

test('haversine: London Heathrow to New York JFK with coordinates rounded to 2 dp', () => {
  assert.ok(Math.abs(haversine(51.47, -0.45, 40.64, -73.79) - 3443.16) < 0.05);
});

test('haversine is zero for the same point and symmetric', () => {
  assert.equal(haversine(10, 20, 10, 20), 0);
  assert.equal(haversine(51.47, -0.45, -37.67, 144.85), haversine(-37.67, 144.85, 51.47, -0.45));
});

test('vector angle and haversine agree', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2000; i++) {
    const a = [rnd() * 180 - 90, rnd() * 360 - 180], b = [rnd() * 180 - 90, rnd() * 360 - 180];
    const h = haversine(a[0], a[1], b[0], b[1]);
    assert.ok(Math.abs(angle(toVec(...a), toVec(...b)) * R_MI - h) < 1e-6 * Math.max(1, h));
  }
});

test('the sphere stays within 0.6% of the WGS-84 ellipsoid (the basis for a 0.5–0.6% tolerance)', () => {
  let seed = 11, worst = 0;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 3000; i++) {
    const a = [rnd() * 160 - 80, rnd() * 360 - 180], b = [rnd() * 160 - 80, rnd() * 360 - 180];
    const e = ellipsoidMiles(a[0], a[1], b[0], b[1]);
    if (e < 100) continue;
    worst = Math.max(worst, Math.abs(haversine(a[0], a[1], b[0], b[1]) / e - 1));
  }
  assert.ok(worst < 0.006, `worst relative gap ${worst}`);
});

test('arcs that cross, miss, or only touch', () => {
  const v = (la, lo) => toVec(la, lo);
  assert.equal(arcsCross(v(0, -10), v(0, 10), v(-10, 0), v(10, 0)), true);
  assert.equal(arcsCross(v(0, -10), v(0, 10), v(5, 20), v(15, 20)), false);
  assert.equal(arcsCross(v(0, -10), v(0, 0), v(0, 0), v(10, 0)), false, 'shared endpoint is not a crossing');
});

test('point in spherical polygon, including one that crosses the antimeridian', () => {
  const sq = new SphericalPolygon([[-5, -5], [-5, 5], [5, 5], [5, -5]]);
  assert.equal(sq.contains(toVec(0, 0)), true);
  assert.equal(sq.contains(toVec(10, 10)), false);
  const am = new SphericalPolygon([[170, 50], [170, 60], [-170, 60], [-170, 50]]);
  assert.equal(am.contains(toVec(55, 180)), true);
  assert.equal(am.contains(toVec(55, 0)), false);
});

test('polygon blocks an arc through it and lets one beside it pass', () => {
  const sq = new SphericalPolygon([[-5, -5], [-5, 5], [5, 5], [5, -5]]);
  assert.equal(sq.blocks(toVec(0, -20), toVec(0, 20)), true);
  assert.equal(sq.blocks(toVec(10, -20), toVec(10, 20)), false);
  assert.equal(sq.blocks(toVec(-2, -2), toVec(2, 2)), true, 'arc wholly inside');
});

test('slerp stays on the great circle', () => {
  const a = toVec(51.47, -0.45), b = toVec(40.64, -73.79), m = slerp(a, b, 0.5);
  assert.ok(Math.abs(angle(a, m) - angle(m, b)) < 1e-12);
});

test('initial true course: due east on the equator, and London to New York heads west-north-west', () => {
  assert.ok(Math.abs(initialCourse(0, 0, 0, 10) - 90) < 1e-9);
  assert.ok(Math.abs(initialCourse(10, 0, 0, 0) - 180) < 1e-9);
  const c = initialCourse(51.4707, -0.4599, 40.6394, -73.7793);
  assert.ok(c > 285 && c < 290, `course ${c}`);
});
