-- Great-circle distance and cost per mile in SQL (PostgreSQL).
-- Same formula and radius as src/geo.js, so the page, the Python and the warehouse agree.

-- Haversine, statute miles, mean Earth radius 3,958.8 mi.
CREATE OR REPLACE FUNCTION great_circle_mi(lat1 double precision, lon1 double precision,
                                           lat2 double precision, lon2 double precision)
RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT 2 * 3958.8 * asin(least(1, sqrt(
           power(sin(radians(lat2 - lat1) / 2), 2)
         + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2))))
$$;

-- Expected tables:
--   airports(iata text primary key, lat double precision, lon double precision)   -- one list for every distance
--   segments(segment_id, carrier text, origin text, destination text, fare_usd numeric)

-- 1. Cost per great-circle mile by carrier.
--    The denominator is the distance between the ticketed airports, never the miles the aircraft flew,
--    so a carrier that detours round closed airspace does not look cheaper for it.
CREATE OR REPLACE VIEW carrier_cost_per_mile AS
WITH seg AS (
  SELECT s.carrier, s.fare_usd,
         great_circle_mi(o.lat, o.lon, d.lat, d.lon) AS gc_mi
  FROM segments s
  JOIN airports o ON o.iata = s.origin
  JOIN airports d ON d.iata = s.destination
)
SELECT carrier,
       count(*)                                          AS segments,
       sum(fare_usd)                                     AS spend_usd,
       round(sum(gc_mi)::numeric, 0)                     AS gc_miles,
       round(sum(fare_usd) / nullif(sum(gc_mi), 0)::numeric, 4) AS usd_per_gc_mile
FROM seg
GROUP BY carrier;

-- 2. Segments that cannot be priced per mile because an airport is missing from the list.
--    Run before (1): an inner join would silently drop them.
CREATE OR REPLACE VIEW segments_missing_airport AS
SELECT s.*
FROM segments s
LEFT JOIN airports o ON o.iata = s.origin
LEFT JOIN airports d ON d.iata = s.destination
WHERE o.iata IS NULL OR d.iata IS NULL;

-- 3. Data-quality check: airports whose coordinates disagree with a reference list
--    (for example OurAirports) by more than 5 miles. A wrong coordinate shifts every distance that uses it.
--    reference_airports(iata text primary key, lat double precision, lon double precision)
CREATE OR REPLACE FUNCTION airports_off_reference(threshold_mi double precision DEFAULT 5)
RETURNS TABLE (iata text, miles_apart numeric)
LANGUAGE sql STABLE AS $$
  SELECT a.iata, round(great_circle_mi(a.lat, a.lon, r.lat, r.lon)::numeric, 1)
  FROM airports a
  JOIN reference_airports r ON r.iata = a.iata
  WHERE great_circle_mi(a.lat, a.lon, r.lat, r.lon) > threshold_mi
  ORDER BY 2 DESC
$$;
