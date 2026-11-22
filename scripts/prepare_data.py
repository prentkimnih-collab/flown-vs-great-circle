"""Build the app's data files from public sources.

Inputs (download first, see README "Rebuilding the data"):
  --airports   OurAirports airports.csv            (public domain)
  --firs       VATSpy Boundaries.geojson            (CC BY-SA 4.0)
  --land       world-atlas land-50m.json            (Natural Earth, public domain)
  --land-coarse world-atlas land-110m.json          (Natural Earth, public domain; drawn while the globe moves)

Outputs:
  src/data/airports.json   large scheduled airports with an IATA code
  src/data/airspace.json   simplified closed-airspace polygons (derived from VATSpy, CC BY-SA 4.0)
  src/data/land.json       copy of the land TopoJSON used by the map at rest
  src/data/land-110m.json  coarser copy drawn while the globe is dragged
"""
import argparse
import csv
import json
import pathlib
import shutil

from shapely.geometry import shape, Polygon, MultiPolygon
from shapely.ops import unary_union
from shapely.geometry.polygon import orient

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "src" / "data"

# Flight information regions (FIRs) that make up each closable airspace.
# Russia's ICAO prefixes are UE, UH, UI, UL, UN, UO, UR, US, UU, UW plus Kaliningrad (UMKK).
AIRSPACES = {
    "russia":   {"name": "Russia",   "firs": ["UEEE", "UHHH", "UHMM", "UIII", "ULLL", "UNKL", "UNNT", "URRV",
                                              "USSV", "USTV", "UUWV", "UWWW", "UMKK"], "shift": True},
    "ukraine":  {"name": "Ukraine",  "firs": ["UKR"]},
    "belarus":  {"name": "Belarus",  "firs": ["UMMV"]},
    "iran":     {"name": "Iran",     "firs": ["OIIX"]},
    "iraq":     {"name": "Iraq",     "firs": ["ORBB"]},
    "pakistan": {"name": "Pakistan", "firs": ["OPKR", "OPLR"]},
}
SIMPLIFY_DEG = 0.35   # generalisation tolerance
BUFFER_DEG = 0.08     # small outward margin so routes do not graze the boundary


def shift_lon(geom):
    """Move longitudes to 0..360 so polygons that cross the antimeridian (Chukotka) join up."""
    def sh(poly):
        ext = [((x + 360) % 360 if x < 0 else x, y) for x, y in poly.exterior.coords]
        return Polygon(ext)
    polys = list(geom.geoms) if isinstance(geom, MultiPolygon) else [geom]
    return MultiPolygon([sh(p) for p in polys])


def build_airspace(fir_path):
    feats = {f["properties"]["id"]: f for f in json.load(open(fir_path))["features"]}
    out = []
    for key, spec in AIRSPACES.items():
        geoms = []
        for fir in spec["firs"]:
            g = shape(feats[fir]["geometry"]).buffer(0)
            geoms.append(shift_lon(g).buffer(0) if spec.get("shift") else g)
        u = unary_union(geoms).buffer(BUFFER_DEG, join_style=2).simplify(SIMPLIFY_DEG, preserve_topology=True)
        polys = sorted(list(u.geoms) if isinstance(u, MultiPolygon) else [u], key=lambda p: -p.area)
        rings = []
        for p in polys:
            if p.area < 0.5:          # drop slivers and tiny islands
                continue
            p = orient(p, sign=-1.0)  # clockwise exterior, as d3-geo expects for spherical polygons
            ring = []
            for x, y in p.exterior.coords[:-1]:
                x = x - 360 if x > 180 else x
                pt = [round(x, 3), round(min(90.0, max(-90.0, y)), 3)]
                if not ring or ring[-1] != pt:
                    ring.append(pt)
            rings.append(ring)
        out.append({"id": key, "name": spec["name"], "firs": spec["firs"], "rings": rings})
        print(f"{key:9s} rings={len(rings)} vertices={sum(len(r) for r in rings)}")
    return out


def build_airports(path):
    rows = []
    with open(path, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["type"] != "large_airport" or r["scheduled_service"] != "yes" or not r["iata_code"]:
                continue
            rows.append({"iata": r["iata_code"], "name": r["name"], "city": r["municipality"],
                         "country": r["iso_country"], "lat": round(float(r["latitude_deg"]), 4),
                         "lon": round(float(r["longitude_deg"]), 4)})
    rows.sort(key=lambda a: a["iata"])
    seen, uniq = set(), []
    for a in rows:
        if a["iata"] not in seen:
            seen.add(a["iata"])
            uniq.append(a)
    print("airports", len(uniq))
    return uniq


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--airports", required=True)
    ap.add_argument("--firs", required=True)
    ap.add_argument("--land", required=True)
    ap.add_argument("--land-coarse", required=True)
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    json.dump(build_airports(a.airports), open(OUT / "airports.json", "w"), separators=(",", ":"))
    meta = {"source": "VATSpy Data Project boundaries (github.com/vatsimnetwork/vatspy-data-project)",
            "licence": "CC BY-SA 4.0", "simplify_deg": SIMPLIFY_DEG, "buffer_deg": BUFFER_DEG,
            "note": "Generalised FIR outlines for illustration; not for navigation."}
    json.dump({"meta": meta, "airspaces": build_airspace(a.firs)}, open(OUT / "airspace.json", "w"), separators=(",", ":"))
    shutil.copy(a.land, OUT / "land.json")
    shutil.copy(a.land_coarse, OUT / "land-110m.json")
