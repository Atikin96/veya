-- Q14 (agreed 2026-12-15, docs/ba-open-questions.md): missing nutrition data is UNKNOWN, not ZERO.
--
-- A planned meal confirmed as eaten (COMPLETED) without any linked diary entry has no recorded actual value, so no
-- KCAL_DIFFERENCE deviation (US-15 rule 1) can be derived from it. As soon as at least one entry is linked to the
-- meal (also later, after confirmation), the actual value is the sum of the linked entries and is evaluated as
-- before; an entry that records 0 kcal is a real value and is evaluated. Rule 2 (SKIPPED/MISSED) and rule 3
-- (constraints) are unchanged.
--
-- Entries are counted per logical item (item_key within the plan), not per plan_item row: a completed meal is copied
-- into every later plan version (frozen, US-16), and an entry logged after a recovery decision links to the copy in
-- the active version while earlier entries stay linked to the row of the older version.
--
-- Concurrency: the plan item row is locked (FOR NO KEY UPDATE) before the entries are summed, so two transactions
-- that link entries to the same meal, or confirm it while an entry is added, are evaluated one after the other and
-- the second one sees the first one's entries. FOR NO KEY UPDATE does not conflict with the KEY SHARE lock that the
-- food_entry foreign key takes on plan_item, so inserting an entry cannot deadlock with this lock.
--
-- Only the function body changes (CREATE OR REPLACE keeps owner, SECURITY DEFINER and the V9 grants).

CREATE OR REPLACE FUNCTION evaluate_meal_deviation(p_plan_item_id uuid) RETURNS boolean
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = veya, pg_temp
AS $$
DECLARE
    v_item    record;
    v_actual  numeric;
    v_entries integer;
BEGIN
    SELECT pi.id, pi.item_key, pi.item_type, pi.status, pi.planned_kcal, pv.daily_plan_id INTO v_item
    FROM plan_item pi JOIN plan_version pv ON pv.id = pi.plan_version_id
    WHERE pi.id = p_plan_item_id
    FOR NO KEY UPDATE OF pi;

    IF NOT FOUND OR v_item.item_type <> 'MEAL' OR v_item.status <> 'COMPLETED' THEN
        RETURN false;
    END IF;

    SELECT count(*), sum(fe.kcal) INTO v_entries, v_actual
    FROM food_entry fe
    JOIN plan_item li ON li.id = fe.plan_item_id
    JOIN plan_version lv ON lv.id = li.plan_version_id
    WHERE lv.daily_plan_id = v_item.daily_plan_id AND li.item_key = v_item.item_key;

    -- Q14: no linked entry = nutrition not recorded (unknown); never treated as 0 kcal.
    IF v_entries = 0 THEN
        RETURN false;
    END IF;

    IF NOT is_significant_kcal_deviation(v_item.planned_kcal, v_actual) THEN
        RETURN false;
    END IF;

    INSERT INTO deviation_event (daily_plan_id, plan_item_id, deviation_type, kcal_difference)
    VALUES (v_item.daily_plan_id, v_item.id, 'KCAL_DIFFERENCE', v_actual - v_item.planned_kcal)
    ON CONFLICT (plan_item_id, deviation_type) WHERE resolved_at IS NULL AND plan_item_id IS NOT NULL
    DO NOTHING;
    RETURN true;
END;
$$;
COMMENT ON FUNCTION evaluate_meal_deviation(uuid) IS 'US-15 rule 1 with Q14: records a KCAL_DIFFERENCE deviation for a completed meal when the sum of the diary entries linked to the item (any plan version) differs from the plan by >= threshold; a completed meal without linked entries has unknown nutrition and records nothing.';
