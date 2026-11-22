// Break a route's flown distance into the parts a cost-per-mile KPI should and should not count.

import { haversine, MI_PER_NM } from './geo.js';

/** Typical extra time sequencing or holding before landing at the arrival airport. */
export function terminalFactor(airport, factors) {
  const t = factors.terminal;
  if (t[airport.iata]) return { ...t[airport.iata], scope: 'airport' };
  if (airport.country === 'US') return { ...t._us, scope: 'region' };
  if (factors.europeCountries.includes(airport.country)) return { ...t._europe, scope: 'region' };
  return { ...t._other, scope: 'assumed' };
}

/** Horizontal en-route inefficiency that applies to a pair of airports. */
export function enrouteFactor(from, to, factors) {
  const eu = factors.europeCountries;
  if (eu.includes(from.country) && eu.includes(to.country)) return factors.enroute.europe;
  if (from.country === 'US' && to.country === 'US') return factors.enroute.us;
  return factors.enroute.default;
}

/**
 * @param {object} o
 * @param {{iata,lat,lon,country}} o.from
 * @param {{iata,lat,lon,country}} o.to
 * @param {import('./route.js').Airspace} o.airspace
 * @param {string[]} o.avoids        airspace ids this carrier does not enter
 * @param {number} o.enroutePct      horizontal en-route extension, percent
 * @param {number} o.holdMinutes     extra time sequencing / holding at arrival
 * @param {number} o.holdSpeedKt     speed flown during that time, knots
 */
export function breakdown({ from, to, airspace, avoids, enroutePct, holdMinutes, holdSpeedKt }) {
  const greatCircle = haversine(from.lat, from.lon, to.lat, to.lon);
  const route = airspace.shortestPath(avoids, from, to);
  if (!route.ok) return { ok: false, greatCircle, reason: route.inside ? `${route.end} is inside closed airspace (${route.inside})` : 'no path around the closed airspace', route };
  const detour = route.direct ? 0 : route.miles - greatCircle;
  const enroute = route.miles * enroutePct / 100;
  const terminal = holdMinutes / 60 * holdSpeedKt * MI_PER_NM;
  const flown = greatCircle + detour + enroute + terminal;
  return {
    ok: true, route, greatCircle, detour, enroute, terminal, flown,
    overPct: (flown / greatCircle - 1) * 100,
    blockedBy: route.blockedBy,
  };
}

/** Cost per mile on a chosen distance basis. */
export const costPerMile = (fare, miles) => (miles > 0 ? fare / miles : NaN);

/**
 * The bias a flown-mile KPI creates: two carriers, same fare, same route.
 * Returns how much cheaper per mile carrier B looks than carrier A when flown miles are the denominator.
 */
export function flownMileBias(fare, a, b) {
  const cpmA = costPerMile(fare, a.flown), cpmB = costPerMile(fare, b.flown);
  return { cpmA, cpmB, cpmGreatCircle: costPerMile(fare, a.greatCircle), bLooksCheaperPct: (1 - cpmB / cpmA) * 100 };
}
