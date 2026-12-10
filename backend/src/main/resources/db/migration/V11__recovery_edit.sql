-- V11: Recovery EDIT (US-18, Q12 agreed 2026-12-09 = option (b)).
-- EDIT lets the user decide per proposed change: APPLY it (optionally with another meal/exercise, portion, duration or
-- time) or SKIP it. The application validates edited values against the hard constraints (US-16) and the catalogue;
-- this procedure checks ownership, the decision state and baseVersion under the plan row lock (NFR-10), then stores the
-- decision, the per-change choices and the new plan version in the caller's transaction (NFR-09).
-- Existing objects (apply_recovery_decision, V7) are not changed; its subset-only EDIT path is no longer used by the API.

CREATE TABLE recovery_decision_edit (
    id                uuid          NOT NULL DEFAULT gen_random_uuid(),
    decision_id       uuid          NOT NULL,
    change_id         uuid          NOT NULL,
    action            varchar(5)    NOT NULL,
    modified          boolean       NOT NULL,
    meal_id           bigint,
    exercise_id       bigint,
    planned_time      time,
    duration_min      smallint,
    portion_percent   smallint,
    planned_kcal      numeric(7, 1),
    planned_protein_g numeric(6, 1),
    planned_fat_g     numeric(6, 1),
    planned_carbs_g   numeric(6, 1),
    CONSTRAINT recovery_decision_edit_pk PRIMARY KEY (id),
    CONSTRAINT recovery_decision_edit_decision_fk FOREIGN KEY (decision_id) REFERENCES recovery_decision (id) ON DELETE CASCADE,
    CONSTRAINT recovery_decision_edit_change_fk FOREIGN KEY (change_id) REFERENCES recovery_change (id) ON DELETE CASCADE,
    CONSTRAINT recovery_decision_edit_meal_fk FOREIGN KEY (meal_id) REFERENCES meal (id),
    CONSTRAINT recovery_decision_edit_exercise_fk FOREIGN KEY (exercise_id) REFERENCES exercise (id),
    CONSTRAINT recovery_decision_edit_change_uq UNIQUE (decision_id, change_id),
    CONSTRAINT recovery_decision_edit_action_check CHECK (action IN ('APPLY', 'SKIP')),
    CONSTRAINT recovery_decision_edit_skip_has_no_values CHECK (action = 'APPLY' OR (
        NOT modified AND meal_id IS NULL AND exercise_id IS NULL AND planned_time IS NULL AND duration_min IS NULL
        AND portion_percent IS NULL AND planned_kcal IS NULL AND planned_protein_g IS NULL
        AND planned_fat_g IS NULL AND planned_carbs_g IS NULL)),
    CONSTRAINT recovery_decision_edit_one_item CHECK (meal_id IS NULL OR exercise_id IS NULL),
    CONSTRAINT recovery_decision_edit_portion_range CHECK (portion_percent IS NULL OR portion_percent BETWEEN 25 AND 200),
    CONSTRAINT recovery_decision_edit_duration_range CHECK (duration_min IS NULL OR duration_min BETWEEN 1 AND 600),
    CONSTRAINT recovery_decision_edit_kcal_range CHECK (planned_kcal IS NULL OR planned_kcal BETWEEN 0 AND 10000),
    CONSTRAINT recovery_decision_edit_protein_range CHECK (planned_protein_g IS NULL OR planned_protein_g BETWEEN 0 AND 1000),
    CONSTRAINT recovery_decision_edit_fat_range CHECK (planned_fat_g IS NULL OR planned_fat_g BETWEEN 0 AND 1000),
    CONSTRAINT recovery_decision_edit_carbs_range CHECK (planned_carbs_g IS NULL OR planned_carbs_g BETWEEN 0 AND 1000)
);
COMMENT ON TABLE recovery_decision_edit IS 'Per-change choice of an EDIT decision (US-18, Q12 option b): APPLY (possibly with edited values) or SKIP. Written only by apply_recovery_edit; never updated.';
COMMENT ON COLUMN recovery_decision_edit.id IS 'Surrogate key.';
COMMENT ON COLUMN recovery_decision_edit.decision_id IS 'EDIT decision (FK recovery_decision, cascade).';
COMMENT ON COLUMN recovery_decision_edit.change_id IS 'Proposed change the choice refers to (FK recovery_change, cascade); every change of the proposal has exactly one row.';
COMMENT ON COLUMN recovery_decision_edit.action IS 'APPLY the change (with the stored values) or SKIP it (the original item stays; an ADD is not added).';
COMMENT ON COLUMN recovery_decision_edit.modified IS 'True when the applied values differ from the proposed change (user-edited item).';
COMMENT ON COLUMN recovery_decision_edit.meal_id IS 'Applied MEAL catalogue meal (FK meal); NULL for SKIP, REMOVE and workouts.';
COMMENT ON COLUMN recovery_decision_edit.exercise_id IS 'Applied WORKOUT exercise (FK exercise); NULL for SKIP, REMOVE and meals.';
COMMENT ON COLUMN recovery_decision_edit.planned_time IS 'Applied planned time; NULL = no time.';
COMMENT ON COLUMN recovery_decision_edit.duration_min IS 'Applied WORKOUT duration, minutes (1-600).';
COMMENT ON COLUMN recovery_decision_edit.portion_percent IS 'Applied MEAL portion as a percentage of the catalogue serving (25-200); nutrition below is scaled by it.';
COMMENT ON COLUMN recovery_decision_edit.planned_kcal IS 'Applied MEAL planned kcal (catalogue value scaled by the portion).';
COMMENT ON COLUMN recovery_decision_edit.planned_protein_g IS 'Applied MEAL planned protein, grams.';
COMMENT ON COLUMN recovery_decision_edit.planned_fat_g IS 'Applied MEAL planned fat, grams.';
COMMENT ON COLUMN recovery_decision_edit.planned_carbs_g IS 'Applied MEAL planned carbohydrates, grams.';

CREATE INDEX recovery_decision_edit_change_idx ON recovery_decision_edit (change_id);

-- History is never rewritten: the stored choices are immutable.
CREATE TRIGGER recovery_decision_edit_no_update
    BEFORE UPDATE ON recovery_decision_edit
    FOR EACH ROW EXECUTE FUNCTION reject_update();

-- Parsed EDIT input: one row per element of the JSON array
--   {"changeId": uuid, "action": "APPLY"|"SKIP", "mealId", "exerciseId", "plannedTime", "durationMin",
--    "portionPercent", "kcal", "proteinG", "fatG", "carbsG"}
-- For APPLY of a REPLACE/ADD change the element carries the complete applied item (validated by the application);
-- APPLY of a REMOVE change and SKIP carry no values.
CREATE FUNCTION recovery_edit_rows(p_edits jsonb)
    RETURNS TABLE (change_id uuid, action text, meal_id bigint, exercise_id bigint, planned_time time,
                   duration_min integer, portion_percent integer, kcal numeric, protein_g numeric, fat_g numeric,
                   carbs_g numeric)
    LANGUAGE sql
    IMMUTABLE
    SET search_path = veya, pg_temp
AS $$
    SELECT e."changeId", e.action, e."mealId", e."exerciseId", e."plannedTime", e."durationMin", e."portionPercent",
           e.kcal, e."proteinG", e."fatG", e."carbsG"
    FROM jsonb_to_recordset(p_edits) AS e("changeId" uuid, action text, "mealId" bigint, "exerciseId" bigint,
                                          "plannedTime" time, "durationMin" integer, "portionPercent" integer,
                                          kcal numeric, "proteinG" numeric, "fatG" numeric, "carbsG" numeric)
$$;
COMMENT ON FUNCTION recovery_edit_rows(jsonb) IS
    'Parses the JSON edits of an EDIT decision (US-18) into typed rows; used only by apply_recovery_edit.';

CREATE PROCEDURE apply_recovery_edit(
    p_user_id      uuid,
    p_proposal_id  uuid,
    p_base_version integer,
    p_edits        jsonb,
    INOUT p_new_version_no integer DEFAULT NULL
)
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = veya, pg_temp
AS $$
DECLARE
    v_ctx         record;
    v_items       jsonb;
    v_version_id  uuid;
    v_decision_id uuid;
BEGIN
    p_new_version_no := NULL;

    -- Lock the plan row: concurrent decisions for the same plan are serialised here (as in apply_recovery_decision).
    SELECT p.id AS proposal_id, p.base_version_no, dp.id AS plan_id, dp.user_id, dp.plan_date, dp.current_version_no
    INTO v_ctx
    FROM recovery_proposal p JOIN daily_plan dp ON dp.id = p.daily_plan_id
    WHERE p.id = p_proposal_id
    FOR UPDATE OF dp;

    IF NOT FOUND OR v_ctx.user_id IS DISTINCT FROM p_user_id THEN
        RAISE EXCEPTION 'Proposal not found' USING ERRCODE = 'VY404';
    END IF;
    IF EXISTS (SELECT 1 FROM recovery_decision WHERE proposal_id = p_proposal_id) THEN
        RAISE EXCEPTION 'Proposal is already decided' USING ERRCODE = 'VY409';
    END IF;
    IF p_base_version IS DISTINCT FROM v_ctx.base_version_no OR v_ctx.base_version_no <> v_ctx.current_version_no THEN
        RAISE EXCEPTION 'Stale baseVersion %: active plan version is %', p_base_version, v_ctx.current_version_no
            USING ERRCODE = 'VY409';
    END IF;

    -- The edits: an array of objects with well-typed values ...
    IF p_edits IS NULL OR jsonb_typeof(p_edits) <> 'array' THEN
        RAISE EXCEPTION 'Invalid edit: edits must be an array' USING ERRCODE = 'VY400';
    END IF;
    BEGIN
        PERFORM count(*) FROM recovery_edit_rows(p_edits);
    EXCEPTION WHEN data_exception THEN
        RAISE EXCEPTION 'Invalid edit: malformed values' USING ERRCODE = 'VY400';
    END;

    -- ... exactly one APPLY or SKIP for every change of this proposal ...
    IF EXISTS (SELECT 1 FROM recovery_edit_rows(p_edits) i
               WHERE i.change_id IS NULL OR i.action IS NULL OR i.action NOT IN ('APPLY', 'SKIP'))
       OR (SELECT count(DISTINCT i.change_id) FROM recovery_edit_rows(p_edits) i)
          <> (SELECT count(*) FROM recovery_edit_rows(p_edits))
       OR (SELECT count(*) FROM recovery_edit_rows(p_edits))
          <> (SELECT count(*) FROM recovery_change WHERE proposal_id = p_proposal_id)
       OR EXISTS (SELECT 1 FROM recovery_edit_rows(p_edits) i
                  WHERE NOT EXISTS (SELECT 1 FROM recovery_change c
                                    WHERE c.id = i.change_id AND c.proposal_id = p_proposal_id))
    THEN
        RAISE EXCEPTION 'Invalid edit: give exactly one APPLY or SKIP for every change of this proposal'
            USING ERRCODE = 'VY400';
    END IF;
    -- ... at least one of them applied (skipping everything is a REJECT) ...
    IF NOT EXISTS (SELECT 1 FROM recovery_edit_rows(p_edits) i WHERE i.action = 'APPLY') THEN
        RAISE EXCEPTION 'Invalid edit: apply at least one change, or reject the proposal' USING ERRCODE = 'VY400';
    END IF;
    -- ... and values that fit the change: none for SKIP/REMOVE, a complete MEAL or WORKOUT otherwise.
    IF EXISTS (
        SELECT 1 FROM recovery_edit_rows(p_edits) i JOIN recovery_change c ON c.id = i.change_id
        WHERE CASE
            WHEN i.action = 'SKIP' OR c.change_type = 'REMOVE' THEN
                num_nonnulls(i.meal_id, i.exercise_id, i.planned_time, i.duration_min, i.portion_percent,
                             i.kcal, i.protein_g, i.fat_g, i.carbs_g) > 0
            WHEN c.item_type = 'MEAL' THEN
                i.meal_id IS NULL OR i.exercise_id IS NOT NULL OR i.duration_min IS NOT NULL
                OR i.kcal IS NULL OR i.protein_g IS NULL OR i.fat_g IS NULL OR i.carbs_g IS NULL
                OR coalesce(i.portion_percent, 100) NOT BETWEEN 25 AND 200
                OR NOT EXISTS (SELECT 1 FROM meal m WHERE m.id = i.meal_id)
            ELSE
                i.exercise_id IS NULL OR i.meal_id IS NOT NULL OR i.duration_min IS NULL
                OR i.duration_min NOT BETWEEN 1 AND 600 OR i.portion_percent IS NOT NULL
                OR num_nonnulls(i.kcal, i.protein_g, i.fat_g, i.carbs_g) > 0
                OR NOT EXISTS (SELECT 1 FROM exercise x WHERE x.id = i.exercise_id)
        END)
    THEN
        RAISE EXCEPTION 'Invalid edit: values do not match the proposed change' USING ERRCODE = 'VY400';
    END IF;

    -- Remaining items of the new version: PLANNED items of the active version with the applied (edited) changes;
    -- a skipped change keeps the original item; applied ADD changes are appended. A meal keeps its slot.
    SELECT coalesce(jsonb_agg(item), '[]'::jsonb) INTO v_items
    FROM (
        SELECT CASE WHEN c.change_type = 'REPLACE' AND i.action = 'APPLY' THEN
                   jsonb_build_object('itemKey', pi.item_key, 'itemType', c.item_type, 'mealSlot', c.meal_slot_code,
                                      'plannedTime', i.planned_time, 'mealId', i.meal_id, 'exerciseId', i.exercise_id,
                                      'kcal', round(i.kcal, 1), 'proteinG', round(i.protein_g, 1),
                                      'fatG', round(i.fat_g, 1), 'carbsG', round(i.carbs_g, 1),
                                      'durationMin', i.duration_min)
               ELSE
                   jsonb_build_object('itemKey', pi.item_key, 'itemType', pi.item_type, 'mealSlot', pi.meal_slot_code,
                                      'plannedTime', pi.planned_time, 'mealId', pi.meal_id, 'exerciseId', pi.exercise_id,
                                      'kcal', pi.planned_kcal, 'proteinG', pi.planned_protein_g, 'fatG', pi.planned_fat_g,
                                      'carbsG', pi.planned_carbs_g, 'durationMin', pi.duration_min)
               END AS item
        FROM plan_item pi
        JOIN plan_version pv ON pv.id = pi.plan_version_id
        LEFT JOIN recovery_change c ON c.target_item_id = pi.id AND c.proposal_id = p_proposal_id
        LEFT JOIN recovery_edit_rows(p_edits) i ON i.change_id = c.id
        WHERE pv.daily_plan_id = v_ctx.plan_id
          AND pv.version_no = v_ctx.current_version_no
          AND pi.status = 'PLANNED'
          AND NOT (c.change_type IS NOT DISTINCT FROM 'REMOVE' AND i.action IS NOT DISTINCT FROM 'APPLY')
        UNION ALL
        SELECT jsonb_build_object('itemType', c.item_type, 'mealSlot', c.meal_slot_code,
                                  'plannedTime', i.planned_time, 'mealId', i.meal_id, 'exerciseId', i.exercise_id,
                                  'kcal', round(i.kcal, 1), 'proteinG', round(i.protein_g, 1),
                                  'fatG', round(i.fat_g, 1), 'carbsG', round(i.carbs_g, 1),
                                  'durationMin', i.duration_min)
        FROM recovery_change c JOIN recovery_edit_rows(p_edits) i ON i.change_id = c.id
        WHERE c.proposal_id = p_proposal_id AND c.change_type = 'ADD' AND i.action = 'APPLY'
    ) s;

    p_new_version_no := create_plan_version(
        v_ctx.user_id, v_ctx.plan_date, v_ctx.current_version_no, 'RECOVERY_EDITED', v_items);

    SELECT id INTO v_version_id FROM plan_version
    WHERE daily_plan_id = v_ctx.plan_id AND version_no = p_new_version_no;

    INSERT INTO recovery_decision (proposal_id, decision, resulting_version_id)
    VALUES (p_proposal_id, 'EDIT', v_version_id)
    RETURNING id INTO v_decision_id;

    INSERT INTO recovery_decision_edit (decision_id, change_id, action, modified, meal_id, exercise_id, planned_time,
                                        duration_min, portion_percent, planned_kcal, planned_protein_g, planned_fat_g,
                                        planned_carbs_g)
    SELECT v_decision_id, i.change_id, i.action,
           i.action = 'APPLY' AND c.change_type <> 'REMOVE' AND (
               i.meal_id IS DISTINCT FROM c.meal_id OR i.exercise_id IS DISTINCT FROM c.exercise_id
               OR i.planned_time IS DISTINCT FROM c.planned_time OR i.duration_min IS DISTINCT FROM c.duration_min
               OR coalesce(i.portion_percent, 100) <> 100),
           i.meal_id, i.exercise_id, i.planned_time, i.duration_min, i.portion_percent,
           round(i.kcal, 1), round(i.protein_g, 1), round(i.fat_g, 1), round(i.carbs_g, 1)
    FROM recovery_edit_rows(p_edits) i JOIN recovery_change c ON c.id = i.change_id;

    UPDATE deviation_event SET resolved_at = now() WHERE daily_plan_id = v_ctx.plan_id AND resolved_at IS NULL;
    UPDATE daily_plan SET recovery_required = false WHERE id = v_ctx.plan_id;
END;
$$;
COMMENT ON PROCEDURE apply_recovery_edit(uuid, uuid, integer, jsonb, integer) IS
    'US-18 EDIT (Q12 option b): checks ownership, decision state and baseVersion under the plan row lock, validates one APPLY/SKIP per change, then stores the EDIT decision, the per-change choices and the new plan version (RECOVERY_EDITED) in the caller''s transaction (NFR-09). Invalid edit -> VY400, stale -> VY409 (NFR-10).';

-- Privileges: nobody executes the routines unless granted; the application writes edits only through the procedure.
REVOKE EXECUTE ON FUNCTION recovery_edit_rows(jsonb) FROM PUBLIC;
REVOKE EXECUTE ON PROCEDURE apply_recovery_edit(uuid, uuid, integer, jsonb, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION recovery_edit_rows(jsonb) TO veya_admin;
GRANT EXECUTE ON PROCEDURE apply_recovery_edit(uuid, uuid, integer, jsonb, integer) TO veya_app, veya_admin;
GRANT SELECT ON recovery_decision_edit TO veya_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON recovery_decision_edit TO veya_admin;
