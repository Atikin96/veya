-- NFR-02 fixed benchmark dataset: enlarges the reference catalogue to more than 100 meals and more than 100
-- exercises, so that recovery runs with the full bounded candidate set (<= 100 meal + <= 100 activity candidates,
-- JdbcPlanStore.CANDIDATE_LIMIT).
--
-- ONLY for a disposable benchmark database (the CI E2E/benchmark job, or a local stack you are going to reset).
-- This is NOT a migration and is never applied to staging or production. Remove with benchmark_catalogue_cleanup.sql.
-- Deterministic: 8 variants of every reference meal and exercise (V10 + V12) with slightly different portions / MET
-- values.

BEGIN;

INSERT INTO veya.meal (name, meal_slot_code, prep_time_min)
SELECT m.name || ' (benchmark variant ' || g || ')', m.meal_slot_code, m.prep_time_min
FROM veya.meal m
CROSS JOIN generate_series(1, 8) AS g
WHERE m.name NOT LIKE '%(benchmark variant %)'
ORDER BY m.id, g;

INSERT INTO veya.meal_component (meal_id, food_item_id, grams)
SELECT v.id, c.food_item_id,
       least(3000, round(c.grams * (0.8 + 0.05 * substring(v.name FROM 'variant ([0-9]+)\)$')::int), 1))
FROM veya.meal v
JOIN veya.meal o ON o.name = regexp_replace(v.name, ' \(benchmark variant [0-9]+\)$', '')
JOIN veya.meal_component c ON c.meal_id = o.id
WHERE v.name LIKE '%(benchmark variant %)';

INSERT INTO veya.exercise (name, met_value, source)
SELECT e.name || ' (benchmark variant ' || g || ')', least(25.0, e.met_value + 0.1 * g), 'LOCAL'
FROM veya.exercise e
CROSS JOIN generate_series(1, 8) AS g
WHERE e.name NOT LIKE '%(benchmark variant %)'
ORDER BY e.id, g;

INSERT INTO veya.exercise_equipment (exercise_id, equipment_code)
SELECT v.id, q.equipment_code
FROM veya.exercise v
JOIN veya.exercise o ON o.name = regexp_replace(v.name, ' \(benchmark variant [0-9]+\)$', '')
JOIN veya.exercise_equipment q ON q.exercise_id = o.id
WHERE v.name LIKE '%(benchmark variant %)';

COMMIT;

SELECT (SELECT count(*) FROM veya.meal) AS meals, (SELECT count(*) FROM veya.exercise) AS exercises;
