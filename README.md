# Flown vs great circle

The distance between two airports is fixed. The distance an aircraft flies between them is not.
This project models where the extra miles come from, and shows why a travel-spend **cost-per-mile KPI should divide by the great-circle distance between the ticketed airports, not by flown miles**.

**Live page:** https://claude.ai/artifact/VR33Utu9osR5N9MEWytyXG

![Globe showing London–Beijing: a European carrier detours round Russia, a Chinese carrier flies the great circle](docs/screenshot.jpg)

## What it shows

Pick a route and two carriers. For each carrier the page splits the estimated flown distance into:

| Part | What it is | Where the number comes from |
|---|---|---|
| Great circle | Shortest distance between the two airports: what the ticket buys | Haversine on a sphere, R = 3,958.8 mi |
| Airspace detour | Shortest way round the airspace this carrier may not enter | Visibility graph + Dijkstra on the sphere |
| En-route extension | Airways, sectors and military areas make flights longer even with nothing closed | EUROCONTROL: 3.16% in Europe (2024); US about 3% (2022); 3% assumed elsewhere |
| Arrival holding | Sequencing and holding in the last 40 NM before landing | EUROCONTROL "additional ASMA time", e.g. 7.48 min at Heathrow (2024), at 220 kt |

Then it prices both carriers per flown mile and per great-circle mile. At the same fare, the carrier that has to detour looks cheaper per flown mile, although the traveller got the same trip. With different fares the ranking can flip.

Example (London → Beijing, both fares $1,000): a European carrier that avoids Russia flies about 6,157 mi, a Chinese carrier about 5,228 mi. Per flown mile the European carrier looks 15% cheaper; per great-circle mile they cost exactly the same.

## How it works

**Great circle.** `src/geo.js`, `python/great_circle.py` and `sql/great_circle.sql` use the same formula and radius, and a test checks that Python and JavaScript agree to 1e-9:

```
a = sin²(Δφ/2) + cos φ₁ · cos φ₂ · sin²(Δλ/2)
d = 2R · asin(√a)
```

Each route is also measured on the WGS-84 ellipsoid with Karney's algorithm (GeographicLib); a test checks that the sphere stays within 0.6% of it on 3,000 random pairs.

**Airspace detour** (`src/route.js`). Closed airspace is a set of spherical polygons, each a country's flight information regions (FIRs) merged and simplified. All geometry is done on unit vectors, so the antimeridian and the poles need no special cases (Russia's outline crosses both).

1. If the great circle does not cross a closed polygon, the carrier flies it.
2. Otherwise the shortest path bends only at convex corners of the polygons. The corners are nudged a hair outward and joined into a visibility graph: two corners are connected when the arc between them crosses no closed polygon. The graph is built once per set of closed airspace and cached.
3. Dijkstra from origin to destination over that graph.

Arc–arc intersection uses the cross product of the two great-circle normals; point-in-polygon casts an arc to a reference point outside the polygon's bounding cap and counts crossings. For the generalised outlines the result is exact. For a real flight it is a lower bound, because aircraft follow airways, keep clear of borders and route for the wind.

**Sanity check.** Helsinki → Tokyo for a carrier that avoids Russia: the model adds 1,890 mi, about 3 h 25 min at 480 kt. Finnair says its flights to Japan now take two to four hours longer than before the closure ([Finnair, 8 Apr 2026](https://www.finnair.com/fi-en/bluewings/world-of-finnair/avoiding-russian-airspace--from-a-shortcut-to-a-detour-2553806)).

## Airspace status (as of 22 Nov 2026)

Each closure is in `src/data/closures.json` with its source and date. Carrier presets:

| Carrier based in | Does not enter |
|---|---|
| Europe, UK or US | Russia, Ukraine, Belarus, Iran, Iraq |
| China | Ukraine |
| Gulf states | Ukraine |
| India | Ukraine, Pakistan |
| No closures (pre-2022) | — |

Every factor in `src/data/factors.json` carries its source and URL, or is marked as an assumption. The page shows the label next to each slider.

## Project layout

```
src/geo.js            spherical geometry: haversine, vectors, arcs, polygons
src/route.js          shortest path round closed airspace
src/model.js          splits flown distance into parts; cost per mile
src/data/             airports, airspace outlines, closures, factors, land
app/                  the page: page.html, app.js (d3 orthographic globe on canvas), style.css
scripts/build.mjs     bundles everything into one HTML file in dist/
scripts/prepare_data.py   rebuilds src/data from the public sources
test/                 node:test suites for geometry, routing and the model
python/               the same distance in Python, with a CLI and unittest
sql/                  the same distance in PostgreSQL, a cost-per-mile view and a data-quality check
```

## Running it

```bash
npm install
npm test                 # 20 tests: geometry, routing, model
npm run build            # dist/index.html, open it in a browser
python -m unittest discover -s python
python python/great_circle.py LHR JFK
psql -v ON_ERROR_STOP=1 -f sql/test_great_circle.sql
```

GitHub Actions runs all three suites on every push.

## Rebuilding the data

Download `airports.csv` from [OurAirports](https://ourairports.com/data/), `Boundaries.geojson` from the [VATSpy Data Project](https://github.com/vatsimnetwork/vatspy-data-project), and `land-50m.json` and `land-110m.json` from the npm package `world-atlas@2`. Then:

```bash
pip install shapely
python scripts/prepare_data.py --airports airports.csv --firs Boundaries.geojson \
  --land land-50m.json --land-coarse land-110m.json
```

## With real flight data

The model stands in for data a travel-spend platform could get:

1. Replace the model with ADS-B tracks (for example from the OpenSky Network) and measure each flight's actual distance.
2. Join the tracks to bookings by flight number and date.
3. Report flown-vs-great-circle by carrier and route as a sustainability and disruption metric, but keep it out of the price KPI.

## Not modelled

Winds and jet-stream routing (for example the North Atlantic tracks), airway structure and departure procedures, fuel or crew stops, and closures that change from day to day. The outlines are simplified to about 0.35° and are not for navigation.

## Licences

Code: MIT. Airports: [OurAirports](https://ourairports.com/data/) (public domain). Land: [Natural Earth](https://www.naturalearthdata.com/) via world-atlas (public domain). `src/data/airspace.json` is derived from the [VATSpy Data Project](https://github.com/vatsimnetwork/vatspy-data-project) boundaries and is licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
