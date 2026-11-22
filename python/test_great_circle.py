"""Run: python -m unittest discover -s python"""
import json
import math
import pathlib
import random
import subprocess
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from great_circle import R_MI, add_distances, airport_distance, haversine_mi, initial_course, load_airports  # noqa: E402


class GreatCircleTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.airports = load_airports()

    def test_known_value(self):
        self.assertAlmostEqual(haversine_mi(51.47, -0.45, 40.64, -73.79), 3443.16, delta=0.05)

    def test_zero_symmetric_and_antipodal(self):
        self.assertEqual(haversine_mi(10, 20, 10, 20), 0)
        self.assertEqual(haversine_mi(1, 2, 3, 4), haversine_mi(3, 4, 1, 2))
        self.assertAlmostEqual(haversine_mi(0, 0, 0, 180), math.pi * R_MI, places=6)

    def test_matches_spherical_law_of_cosines_away_from_small_angles(self):
        rnd = random.Random(3)
        for _ in range(2000):
            a, b, c, d = rnd.uniform(-89, 89), rnd.uniform(-180, 180), rnd.uniform(-89, 89), rnd.uniform(-180, 180)
            p1, p2, dl = map(math.radians, (a, c, d - b))
            cos_d = math.sin(p1) * math.sin(p2) + math.cos(p1) * math.cos(p2) * math.cos(dl)
            slc = R_MI * math.acos(max(-1.0, min(1.0, cos_d)))
            if slc > 50:
                self.assertAlmostEqual(haversine_mi(a, b, c, d), slc, delta=1e-6 * slc)

    def test_initial_course(self):
        self.assertAlmostEqual(initial_course(0, 0, 0, 10), 90)
        self.assertTrue(285 < initial_course(51.4707, -0.4599, 40.6394, -73.7793) < 290)

    def test_airport_lookup(self):
        self.assertAlmostEqual(airport_distance("DXB", "DEL", self.airports), 1355.9, delta=1)
        with self.assertRaises(KeyError):
            airport_distance("LHR", "ZZZ", self.airports)

    def test_add_distances_flags_unknown_codes(self):
        rows = add_distances([{"origin": "lhr", "destination": "JFK"}, {"origin": "LHR", "destination": "ZZZ"}], self.airports)
        self.assertGreater(rows[0]["gc_miles"], 3000)
        self.assertEqual(rows[1]["gc_miles"], "")
        self.assertIn("ZZZ", rows[1]["note"])

    def test_agrees_with_javascript(self):
        """The page and this module must give the same number for every pair of a sample of airports."""
        node = subprocess.run(["node", "--version"], capture_output=True)
        if node.returncode != 0:
            self.skipTest("node not installed")
        codes = sorted(self.airports)[::97]
        pairs = [(a, b) for a in codes for b in codes if a < b]
        geo = (pathlib.Path(__file__).resolve().parent.parent / "src" / "geo.js").as_uri()
        script = (f"import('{geo}').then(g => {{ const ap = {json.dumps({c: self.airports[c] for c in codes})};"
                  f" console.log(JSON.stringify({json.dumps(pairs)}.map(([a, b]) => g.haversine(ap[a].lat, ap[a].lon, ap[b].lat, ap[b].lon)))) }})")
        js = json.loads(subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True).stdout)
        for (a, b), d in zip(pairs, js):
            self.assertAlmostEqual(airport_distance(a, b, self.airports), d, delta=1e-9 * max(1, d))


if __name__ == "__main__":
    unittest.main()
