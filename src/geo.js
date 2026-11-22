// Spherical geometry on a unit sphere. Points are [x, y, z] unit vectors; inputs use degrees.

export const R_MI = 3958.8;   // mean Earth radius, statute miles (6,371 km)
export const R_KM = 6371.0;
export const MI_PER_NM = 1.150779;

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

export const toVec = (lat, lon) => {
  const la = lat * D2R, lo = lon * D2R, c = Math.cos(la);
  return [c * Math.cos(lo), c * Math.sin(lo), Math.sin(la)];
};
export const toLatLon = ([x, y, z]) => [Math.atan2(z, Math.hypot(x, y)) * R2D, Math.atan2(y, x) * R2D];

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => { const n = norm(a); return [a[0] / n, a[1] / n, a[2] / n]; };
export const neg = (a) => [-a[0], -a[1], -a[2]];

/** Angle between two unit vectors, radians. atan2 form stays accurate for tiny and near-antipodal angles. */
export const angle = (a, b) => Math.atan2(norm(cross(a, b)), dot(a, b));

/**
 * Haversine great-circle distance:
 * d = 2R · asin( sqrt( sin²(Δφ/2) + cos φ1 · cos φ2 · sin²(Δλ/2) ) )
 */
export function haversine(lat1, lon1, lat2, lon2, R = R_MI) {
  const p1 = lat1 * D2R, p2 = lat2 * D2R;
  const s = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(((lon2 - lon1) * D2R) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Point at fraction f along the great circle from a to b (spherical linear interpolation). */
export function slerp(a, b, f) {
  const w = angle(a, b);
  if (w < 1e-12) return a;
  const s = Math.sin(w), k1 = Math.sin((1 - f) * w) / s, k2 = Math.sin(f * w) / s;
  return [k1 * a[0] + k2 * b[0], k1 * a[1] + k2 * b[1], k1 * a[2] + k2 * b[2]];
}

/** Densify a polyline of unit vectors into [lon, lat] points, at most `stepDeg` apart. */
export function densify(path, stepDeg = 1) {
  const out = [];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1], n = Math.max(1, Math.ceil(angle(a, b) * R2D / stepDeg));
    for (let k = 0; k < n; k++) { const [la, lo] = toLatLon(slerp(a, b, k / n)); out.push([lo, la]); }
  }
  const [la, lo] = toLatLon(path[path.length - 1]);
  out.push([lo, la]);
  return out;
}

const onArc = (p, a, b, n, eps) => dot(cross(a, p), n) > eps && dot(cross(p, b), n) > eps;

/**
 * True when the minor arcs a→b and c→d cross at a point strictly inside both arcs.
 * Touching at an endpoint does not count, so a path may run through a polygon vertex.
 */
export function arcsCross(a, b, c, d, eps = 1e-12) {
  const n1 = cross(a, b), n2 = cross(c, d), t = cross(n1, n2), tn = norm(t);
  if (tn < 1e-15) return false;                     // same or parallel great circles
  const p = [t[0] / tn, t[1] / tn, t[2] / tn];
  for (const q of [p, neg(p)]) if (onArc(q, a, b, n1, eps) && onArc(q, c, d, n2, eps)) return true;
  return false;
}

/** Smallest angular distance (radians) from point p to the minor arc a→b. */
export function distToArc(p, a, b) {
  const n = unit(cross(a, b));
  const proj = [p[0] - n[0] * dot(p, n), p[1] - n[1] * dot(p, n), p[2] - n[2] * dot(p, n)];
  const pn = norm(proj);
  if (pn > 1e-12) {
    const q = [proj[0] / pn, proj[1] / pn, proj[2] / pn];
    if (dot(cross(a, q), n) >= 0 && dot(cross(q, b), n) >= 0) return Math.abs(Math.asin(Math.max(-1, Math.min(1, dot(p, n)))));
  }
  return Math.min(angle(p, a), angle(p, b));
}

/**
 * Spherical polygon. `ring` is [[lon, lat], ...] without the closing point.
 * Inside test: cast an arc from the point to a reference point known to be outside and count edge crossings.
 */
export class SphericalPolygon {
  constructor(ring) {
    this.lonlat = ring;
    this.v = ring.map(([lon, lat]) => toVec(lat, lon));
    const n = this.v.length;
    let c = [0, 0, 0];
    for (const p of this.v) c = [c[0] + p[0], c[1] + p[1], c[2] + p[2]];
    this.center = unit(c);
    this.radius = Math.max(...this.v.map((p) => angle(p, this.center)));      // bounding cap
    // reference point just outside the cap, in an arbitrary direction that will not line up with
    // vertices; unlike the antipode it is never opposite a point near the centre, so the test arc
    // is always well defined (requires the cap radius to stay under ~85°, true for every airspace here)
    const side = unit(cross(this.center, [0.3123, 0.8417, 0.4404]));
    this.outside = slerp(this.center, side, (this.radius + 0.02) / (Math.PI / 2));
    this.edges = Array.from({ length: n }, (_, i) => [this.v[i], this.v[(i + 1) % n]]);
  }
  /** Could the arc a→b come within the bounding cap? Cheap rejection before edge tests. */
  near(a, b, pad = 0.002) { return distToArc(this.center, a, b) <= this.radius + pad; }
  contains(p) {
    if (angle(p, this.center) > this.radius + 1e-9) return false;
    let k = 0;
    for (const [c, d] of this.edges) if (arcsCross(p, this.outside, c, d, 0)) k++;
    return k % 2 === 1;
  }
  /** Does the arc a→b cross the boundary or pass through the interior? */
  blocks(a, b) {
    if (!this.near(a, b)) return false;
    for (const [c, d] of this.edges) if (arcsCross(a, b, c, d)) return true;
    // no boundary crossing: the arc is either wholly outside or a diagonal through the interior
    return this.contains(slerp(a, b, 0.5));
  }
}

/** Initial true course (degrees, 0–360) of the great circle from point 1 to point 2. */
export function initialCourse(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * D2R, p2 = lat2 * D2R, dl = (lon2 - lon1) * D2R;
  const y = Math.sin(dl) * Math.cos(p2), x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(y, x) * R2D + 360) % 360;
}
