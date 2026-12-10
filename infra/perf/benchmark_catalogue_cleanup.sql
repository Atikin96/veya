-- Removes the NFR-02 benchmark catalogue variants (see benchmark_catalogue.sql). Accounts that planned with them
-- must be deleted first (the benchmark script deletes its own account), otherwise plan items still reference them.
BEGIN;
DELETE FROM veya.meal WHERE name LIKE '%(benchmark variant %)';
DELETE FROM veya.exercise WHERE name LIKE '%(benchmark variant %)';
COMMIT;
SELECT (SELECT count(*) FROM veya.meal) AS meals, (SELECT count(*) FROM veya.exercise) AS exercises;
