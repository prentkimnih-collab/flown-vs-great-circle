"""Great-circle distance between airports: the same formula and radius as src/geo.js.

    python python/great_circle.py LHR JFK
    python python/great_circle.py routes.csv          # CSV with origin,destination columns; adds gc_miles

Standard library only.
"""
from __future__ import annotations

import csv
import json
import math
import pathlib
import sys

R_MI = 3958.8           # mean Earth radius, statute miles (6,371 km)
AIRPORTS_JSON = pathlib.Path(__file__).resolve().parent.parent / "src" / "data" / "airports.json"


def haversine_mi(lat1: float, lon1: float, lat2: float, lon2: float, r: float = R_MI) -> float:
    """d = 2R · asin( sqrt( sin²(Δφ/2) + cos φ1 · cos φ2 · sin²(Δλ/2) ) )"""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def initial_course(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Initial true course of the great circle from point 1 to point 2, degrees 0–360."""
    p1, p2, dl = math.radians(lat1), math.radians(lat2), math.radians(lon2 - lon1)
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def load_airports(path: pathlib.Path = AIRPORTS_JSON) -> dict[str, dict]:
    return {a["iata"]: a for a in json.loads(path.read_text(encoding="utf-8"))}


def airport_distance(origin: str, destination: str, airports: dict[str, dict]) -> float:
    """Great-circle miles between two IATA codes. Raises KeyError naming any code not in the list."""
    missing = [c for c in (origin, destination) if c not in airports]
    if missing:
        raise KeyError(f"not in airport list: {', '.join(missing)}")
    o, d = airports[origin], airports[destination]
    return haversine_mi(o["lat"], o["lon"], d["lat"], d["lon"])


def add_distances(rows: list[dict], airports: dict[str, dict]) -> list[dict]:
    """Add gc_miles to each row with origin/destination; rows with an unknown airport get an empty value and a note."""
    out = []
    for row in rows:
        o, d = row["origin"].strip().upper(), row["destination"].strip().upper()
        try:
            out.append({**row, "gc_miles": round(airport_distance(o, d, airports), 1), "note": ""})
        except KeyError as e:
            out.append({**row, "gc_miles": "", "note": str(e).strip("'\"")})
    return out


def main(argv: list[str]) -> int:
    airports = load_airports()
    if len(argv) == 2 and all(len(x) == 3 for x in argv):
        o, d = (x.upper() for x in argv)
        a, b = airports[o], airports[d]
        print(f"{o}-{d}: {airport_distance(o, d, airports):,.1f} mi, initial true course "
              f"{initial_course(a['lat'], a['lon'], b['lat'], b['lon']):03.0f}°")
        return 0
    if len(argv) == 1:
        with open(argv[0], newline="", encoding="utf-8") as f:
            rows = add_distances(list(csv.DictReader(f)), airports)
        w = csv.DictWriter(sys.stdout, fieldnames=list(rows[0].keys()) if rows else ["origin", "destination", "gc_miles", "note"])
        w.writeheader()
        w.writerows(rows)
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
