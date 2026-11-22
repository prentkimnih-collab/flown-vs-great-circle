-- Self-checking test for great_circle.sql, on throwaway temp tables.
-- Run from the repo root: psql -v ON_ERROR_STOP=1 -f sql/test_great_circle.sql
-- Raises an exception (and psql exits non-zero) if any check fails.

CREATE TEMP TABLE airports (iata text PRIMARY KEY, lat double precision, lon double precision);
CREATE TEMP TABLE reference_airports (iata text PRIMARY KEY, lat double precision, lon double precision);
CREATE TEMP TABLE segments (segment_id int, carrier text, origin text, destination text, fare_usd numeric);

INSERT INTO airports VALUES ('LHR', 51.47, -0.45), ('JFK', 40.64, -73.79), ('PEK', 40.0773, 116.5967);
INSERT INTO reference_airports VALUES ('LHR', 51.4707, -0.4599), ('JFK', 40.6394, -73.7793), ('PEK', 40.2, 116.8);
INSERT INTO segments VALUES (1, 'XA', 'LHR', 'JFK', 600), (2, 'XA', 'JFK', 'LHR', 600), (3, 'XB', 'LHR', 'PEK', 900), (4, 'XB', 'LHR', 'ZZZ', 100);

-- create the function and views on top of the temp tables
\i sql/great_circle.sql

DO $$
DECLARE d double precision; n int; c numeric;
BEGIN
  d := great_circle_mi(51.47, -0.45, 40.64, -73.79);
  IF abs(d - 3443.16) > 0.05 THEN RAISE EXCEPTION 'LHR-JFK: got %', d; END IF;

  d := great_circle_mi(10, 20, 10, 20);
  IF d <> 0 THEN RAISE EXCEPTION 'zero distance: got %', d; END IF;

  d := great_circle_mi(0, 0, 0, 180);
  IF abs(d - pi() * 3958.8) > 1e-6 THEN RAISE EXCEPTION 'antipodal: got %', d; END IF;

  SELECT usd_per_gc_mile INTO c FROM carrier_cost_per_mile WHERE carrier = 'XA';
  IF abs(c - round(1200 / (2 * 3443.16)::numeric, 4)) > 0.0001 THEN RAISE EXCEPTION 'cost per mile XA: got %', c; END IF;

  SELECT count(*) INTO n FROM segments_missing_airport;
  IF n <> 1 THEN RAISE EXCEPTION 'missing-airport segments: got %', n; END IF;

  SELECT count(*) INTO n FROM airports_off_reference(5);
  IF n <> 1 THEN RAISE EXCEPTION 'airports off reference: got %', n; END IF;

  RAISE NOTICE 'all SQL checks passed';
END $$;
