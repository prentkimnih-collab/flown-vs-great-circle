import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Airspace } from '../src/route.js';
import { breakdown, terminalFactor, enrouteFactor, flownMileBias } from '../src/model.js';

const load = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url)));
const factors = load('../src/data/factors.json');
const airspace = new Airspace(load('../src/data/airspace.json').airspaces);
const AP = Object.fromEntries(load('../src/data/airports.json').map((a) => [a.iata, a]));
const CARRIERS = load('../src/data/closures.json').carriers;

test('terminal factor: airport figure where published, regional average otherwise', () => {
  assert.equal(terminalFactor(AP.LHR, factors).minutes, 7.48);
  assert.equal(terminalFactor(AP.JFK, factors).minutes, 2.22);
  assert.equal(terminalFactor(AP.FRA, factors).minutes, 2.35);
  assert.equal(terminalFactor(AP.HND, factors).scope, 'assumed');
});

test('en-route factor by region', () => {
  assert.equal(enrouteFactor(AP.LHR, AP.FRA, factors).pct, 3.16);
  assert.equal(enrouteFactor(AP.JFK, AP.LAX, factors).pct, 3.0);
  assert.equal(enrouteFactor(AP.LHR, AP.JFK, factors).label, 'Assumed');
});

test('the parts add up to the flown distance', () => {
  const b = breakdown({ from: AP.JFK, to: AP.LHR, airspace, avoids: CARRIERS.european.avoids, enroutePct: 3, holdMinutes: 7.48, holdSpeedKt: 220 });
  assert.equal(b.ok, true);
  assert.ok(Math.abs(b.greatCircle + b.detour + b.enroute + b.terminal - b.flown) < 1e-9);
  assert.equal(b.detour, 0);
  // 7.48 minutes at 220 kt is 27.4 NM, i.e. 31.6 statute miles
  assert.ok(Math.abs(b.terminal - 31.56) < 0.05);
});

test('same fare, longer flown route: the detouring carrier looks cheaper per flown mile', () => {
  const common = { from: AP.LHR, to: AP.PEK, airspace, enroutePct: 3, holdMinutes: 2.3, holdSpeedKt: 220 };
  const eu = breakdown({ ...common, avoids: CARRIERS.european.avoids });
  const cn = breakdown({ ...common, avoids: CARRIERS.chinese.avoids });
  const bias = flownMileBias(1000, cn, eu);
  assert.ok(eu.flown > cn.flown);
  assert.ok(bias.bLooksCheaperPct > 10);
  assert.equal(eu.greatCircle, cn.greatCircle, 'on great-circle miles both carriers are measured alike');
});
