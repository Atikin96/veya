-- V14: timestamps written by the database never move backwards relative to the row they belong to.
--
-- Problem (found by the Playwright E2E suite, 29 Dec 2026): set_updated_at() (V7) wrote now(). now() is the start
-- time of the current transaction, so it can be earlier than a timestamp already stored in the row:
--   1. the wall clock is stepped back (observed in the Docker Desktop VM: steps of 0.4-1.6 s several times a
--      minute; NTP can also step a server clock), or
--   2. the updating transaction started before the transaction that inserted or last updated the row committed
--      (now() is fixed when a transaction starts; READ COMMITTED still sees and updates the newer row).
-- In both cases the CHECK constraints *_updated_after_created (V3-V5) rejected a valid request with SQLSTATE 23514,
-- which the API reports as 400 VALIDATION_FAILED. The same applies to `resolved_at = now()` in
-- apply_recovery_decision (V7) and apply_recovery_edit (V11) against CHECK deviation_event_resolved_after_detected.
--
-- Fix (no data changes, no constraint changes, no change to V7/V11 routines):
--   * set_updated_at():   updated_at := GREATEST(now(), OLD.updated_at, NEW.created_at)
--       - >= OLD.updated_at: the value never goes backwards (also under overlapping transactions: the row lock makes
--         the second updater see the latest row as OLD);
--       - >= NEW.created_at: updated_at >= created_at holds by construction, even if an UPDATE changes created_at;
--       - otherwise now(), exactly as before (in normal operation now() is the largest of the three).
--   * new BEFORE UPDATE trigger on deviation_event: resolved_at := GREATEST(resolved_at, OLD.detected_at).
-- user_consent.withdrawn_at is set by the application, which already clamps it to granted_at (UserConsent.withdraw).
-- All CHECK constraints remain enabled and validated; existing rows already satisfy them.

-- 1. updated_at: same signature, language, security (invoker) and search_path as V7; CREATE OR REPLACE keeps the
--    owner, the privileges (V9: no EXECUTE for PUBLIC) and the six triggers that use it.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = veya, pg_temp
AS $$
BEGIN
    NEW.updated_at := GREATEST(now(), OLD.updated_at, NEW.created_at);
    RETURN NEW;
END;
$$;
COMMENT ON FUNCTION set_updated_at() IS 'Trigger: maintains updated_at on every UPDATE as GREATEST(now(), previous updated_at, created_at), so it never moves backwards when the wall clock is stepped back or the updating transaction started before the row was last written (V14).';

-- 2. resolved_at: runs after deviation_event_guard (BEFORE triggers fire in name order: "..._guard" < "..._resolved_...").
--    The guard still allows only a single resolution; this trigger only raises a resolution time that lies before
--    detected_at to detected_at. GREATEST ignores NULL (GREATEST(NULL, detected_at) = detected_at), so a NULL
--    resolved_at is left untouched explicitly: the trigger must never resolve an unresolved deviation. The WHEN
--    clause below already skips NULL; the check in the body keeps the function safe on its own.
CREATE FUNCTION deviation_event_resolved_not_before_detected() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = veya, pg_temp
AS $$
BEGIN
    IF NEW.resolved_at IS NOT NULL THEN
        NEW.resolved_at := GREATEST(NEW.resolved_at, OLD.detected_at);
    END IF;
    RETURN NEW;
END;
$$;
COMMENT ON FUNCTION deviation_event_resolved_not_before_detected() IS 'Trigger: a deviation is never resolved before it was detected; raises resolved_at to detected_at when now() of the resolving transaction is earlier (clock step or overlapping transactions, V14).';

CREATE TRIGGER deviation_event_resolved_not_before_detected BEFORE UPDATE OF resolved_at ON deviation_event
    FOR EACH ROW WHEN (NEW.resolved_at IS NOT NULL)
    EXECUTE FUNCTION deviation_event_resolved_not_before_detected();

-- Same privileges as the other trigger functions (V9): only the owner. The default privileges of V9 would grant
-- EXECUTE to veya_admin; a trigger function is never called directly, so that grant is removed again.
REVOKE EXECUTE ON FUNCTION deviation_event_resolved_not_before_detected() FROM PUBLIC, veya_admin;
