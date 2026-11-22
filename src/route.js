// Shortest path on the sphere that avoids closed airspace.
// Method: visibility graph over the convex corners of the active polygons, then Dijkstra.
// For polygonal obstacles the true shortest path bends only at convex corners, so this is exact
// for the generalised outlines; it is a lower bound on the detour a real flight has to make.

import { SphericalPolygon, angle, slerp, toVec, unit, R_MI } from './geo.js';

export class Airspace {
  /** @param {{id:string,name:string,rings:number[][][]}[]} airspaces */
  constructor(airspaces) {
    this.polys = [];
    for (const a of airspaces) for (const ring of a.rings) this.polys.push({ id: a.id, name: a.name, poly: new SphericalPolygon(ring) });
    this.cache = new Map();
  }

  active(ids) { const s = new Set(ids); return this.polys.filter((p) => s.has(p.id)); }

  /** Convex corners of the active polygons that are not inside another active polygon. */
  corners(ids) {
    const key = [...ids].sort().join(',');
    if (this.cache.has(key)) return this.cache.get(key);
    const act = this.active(ids), pts = [];
    for (const { poly } of act) {
      const v = poly.v, n = v.length;
      for (let i = 0; i < n; i++) {
        // a corner is convex when the midpoint of its two neighbours lies inside the polygon
        const mid = unit([v[(i + n - 1) % n][0] + v[(i + 1) % n][0], v[(i + n - 1) % n][1] + v[(i + 1) % n][1], v[(i + n - 1) % n][2] + v[(i + 1) % n][2]]);
        if (!poly.contains(mid)) continue;
        // nudge the corner a hair outward so arcs that touch it do not register as entering the polygon
        const out = unit([v[i][0] * 2 - mid[0] * 1, v[i][1] * 2 - mid[1] * 1, v[i][2] * 2 - mid[2] * 1]);
        const p = slerp(v[i], out, 0.002);
        if (act.some((o) => o.poly.contains(p))) continue;
        pts.push(p);
      }
    }
    // visibility between corners, computed once per set of active airspaces
    const vis = pts.map(() => []);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      if (!act.some((o) => o.poly.blocks(pts[i], pts[j]))) { const w = angle(pts[i], pts[j]); vis[i].push([j, w]); vis[j].push([i, w]); }
    }
    const res = { pts, vis, act };
    this.cache.set(key, res);
    return res;
  }

  /**
   * @param {string[]} ids  airspaces the carrier avoids
   * @param {{lat:number,lon:number}} from
   * @param {{lat:number,lon:number}} to
   * @returns {{ok:boolean, path?:number[][], miles?:number, direct?:boolean, inside?:string, blockedBy?:string[]}}
   */
  shortestPath(ids, from, to) {
    const A = toVec(from.lat, from.lon), B = toVec(to.lat, to.lon);
    const act = this.active(ids);
    for (const [p, label] of [[A, 'origin'], [B, 'destination']]) {
      const hit = act.find((o) => o.poly.contains(p));
      if (hit) return { ok: false, inside: hit.name, end: label };
    }
    const blockedBy = [...new Set(act.filter((o) => o.poly.blocks(A, B)).map((o) => o.name))];
    if (!blockedBy.length) return { ok: true, direct: true, path: [A, B], miles: angle(A, B) * R_MI, blockedBy };

    const { pts, vis } = this.corners(ids);
    const n = pts.length, S = n, T = n + 1;
    const free = (p, q) => !act.some((o) => o.poly.blocks(p, q));
    const fromS = [], toT = [];
    for (let i = 0; i < n; i++) { if (free(A, pts[i])) fromS.push(i); if (free(pts[i], B)) toT.push(i); }

    // Dijkstra over corners; graphs here are a few hundred nodes, so an O(n²) scan is fine
    const dist = new Float64Array(n + 2).fill(Infinity), prev = new Int32Array(n + 2).fill(-1), done = new Uint8Array(n + 2);
    dist[S] = 0;
    const neighbours = (u) => {
      if (u === S) return fromS.map((i) => [i, angle(A, pts[i])]);
      const out = vis[u].slice();
      if (toT.includes(u)) out.push([T, angle(pts[u], B)]);
      return out;
    };
    for (;;) {
      let u = -1, best = Infinity;
      for (let i = 0; i < n + 2; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u === -1 || u === T) break;
      done[u] = 1;
      for (const [v, w] of neighbours(u)) if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
    }
    if (!isFinite(dist[T])) return { ok: false, blockedBy };
    const path = [B];
    for (let u = prev[T]; u !== S; u = prev[u]) path.push(pts[u]);
    path.push(A);
    path.reverse();
    return { ok: true, direct: false, path, miles: dist[T] * R_MI, blockedBy };
  }
}
