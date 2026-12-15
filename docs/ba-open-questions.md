# BA open questions and agreed interpretations

Source: `docs/BA_Malafei_Mikita.docx` (corrected version, 27 Must / 7 Should / 4 Could stories).

This file lists places where the BA is ambiguous, contradicts itself, or does not cover something
the Must scope depends on. **Nothing here is decided until its status is `AGREED`.** Do not implement
behavior that depends on an `OPEN` item. When the team agrees, fill in *Decision* and *Date*; if
the decision changes the BA itself, the BA authors update the .docx.

Status values: `OPEN` · `AGREED` · `BA UPDATED` (fixed in the BA, entry kept for traceability).

## Summary

| ID | Topic | Decision (short) | Status |
|---|---|---|---|
| Q1 | Status code for creating a recovery proposal (201 vs 200) | 201 Created | AGREED |
| Q2 | How plan versions and their history are stored | Separate immutable plan versions, each with its own items | AGREED |
| Q3 | Available ingredients and meal/macro data on plan items | Add the required fields to the model | AGREED |
| Q4 | Entities missing from Fig. B.11 that Must stories need | Add with the Must stories that need them | AGREED |
| Q5 | Food exclusions: permanent (profile) or per day (constraint) | Permanent in profile, temporary in daily constraints | AGREED |
| Q6 | LEG-4 "access/export" vs export story US-36 being Could | Minimal JSON export to satisfy LEG-4 | AGREED |
| Q7 | LEG-2 explicit, recorded, versioned health-data consent | Separate consent record with version and time | AGREED |
| Q8 | GDPR Art. 8 — minimum age of users | MVP registration restricted to adults | AGREED |
| Q9 | Module boundaries vs Fig. B.4 / Fig. B.12 | Keep the CLAUDE.md module split | AGREED |
| Q10 | Content of the day summary (US-20) vs history browsing (US-21, Should) | Follow US-20 criteria, no history browsing | AGREED |
| Q11 | PostgreSQL 17 (project) vs reference [23] (PostgreSQL 18 docs) | Keep PostgreSQL 17 | AGREED |
| Q12 | Meaning of EDIT in US-18 | (b): per change APPLY/SKIP; applied items may be edited (same-slot meal, portion 25–200 %, exercise, duration, time), re-validated against hard constraints | AGREED |
| Q13 | How adulthood is confirmed at registration (Q8 mechanism) | Explicit "I am at least 18" confirmation stored as `adult_confirmed_at`; no birth date | AGREED |
| Q14 | A meal marked eaten without any diary entry: deviation from 0 kcal or "eaten as planned"? | — | AGREED — missing nutrition is unknown, not 0 kcal (2026-12-15) |

---

## Q1. Recovery proposal creation: 201 or 200?

- **Conflict:** Table 2.8 — `POST /api/v1/plans/{planId}/recovery-proposals` returns
  **201** (proposalId, baseVersion, changed items, totals, reasons). Fig. B.4 step 13 —
  "Return proposal + reasons (**200**)".
- **Options:** (a) 201 Created — Table 2.8 is the API contract and a proposal is a new resource;
  (b) 200 OK as in the sequence diagram.
- **Recommendation:** (a).
- **Decision:** **AGREED — (a).** Creating a recovery proposal returns **201 Created**; Table 2.8
  is the API contract. **Date:** 2026-11-14

## Q2. Storage of plan versions and history

- **Gap:** Fig. B.11 gives `DailyPlan` only an integer `version`; there is no entity for earlier
  versions. Yet UC-02 postcondition says "history preserves the earlier version", NFR-09 requires
  "decision, new version and history are atomic", §2.3 keeps "stored plan/decision versions" in MVP
  scope, and CLAUDE.md says history is never rewritten. (Browsing history, US-21, is now Should, but
  storing it is still required.)
- **Options:**
  (a) one `daily_plan` row per version (`version`, `is_active`), items copied per version;
  (b) a `plan_version` snapshot table (e.g. JSON of items) next to the mutable active plan;
  (c) versioned `plan_item` rows with `valid_from_version` / `valid_to_version`.
- **Recommendation:** decide before the first `planning` migration; (a) is the simplest to make
  transactional and to test for 409.
- **Decision:** **AGREED.** Plan versions are stored as separate **immutable** versions, each with
  its own set of items. Accepting/editing a proposal or confirming a replacement creates a new
  version; earlier versions are never modified. **Date:** 2026-11-14

## Q3. Available ingredients; meal reference and macros on plan items

- **Gap:** US-15, US-10, G3 and persona Max rely on *available ingredients/products*, but
  `PlanningConstraint` has only `excluded_foods`. `PlanItem` stores `calories / duration` only — no
  meal/exercise reference and no macros, while US-07 compares macros against targets and ingredient
  infeasibility cannot be detected without knowing the meal.
- **Options:** (a) extend the model: `available_ingredients` on the constraint, meal/exercise
  reference and macros on plan items (traced to US-03/07/10/15); (b) narrow the interpretation
  (e.g. "ingredient unavailable" is user-flagged per item) and record it here.
- **Decision:** **AGREED — (a).** Add the fields the Must stories need (available ingredients,
  meal/exercise reference and macros on plan items), traced to US-03, US-07, US-10, US-15.
  **Date:** 2026-11-14

## Q4. Entities required by Must stories but absent from Fig. B.11

- Saved / recent meal templates — US-08 (≤3 actions, template not altered).
- Local food and exercise candidate catalogue — US-09, US-12, UC-01 alt. C ("local candidates"),
  NFR-02 (bounded set ≤100 + ≤100), R1 fallback.
- `recoveryRequired` flag and the deviation trigger that set it — US-15 (and US-21 "triggers").
- **Proposal:** treat these as part of the Must stories that need them (not new features) and
  extend the data model when those stories are implemented.
- **Decision:** **AGREED.** These entities are added incrementally, together with the Must story
  that needs them. **Date:** 2026-11-14

## Q5. Food exclusions: permanent or per day?

- **Ambiguity:** `PlanningConstraint` is keyed by `date` and holds `excluded_foods`;
  `Profile.preferences` also exists. US-03 says "food exclusions, equipment and available time".
- **Options:** (a) permanent exclusions/preferences on the profile, daily time/equipment on
  `PlanningConstraint`; (b) everything per day, as in Fig. B.11.
- **Decision:** **AGREED.** Permanent food exclusions are stored in the profile; temporary
  (day-specific) exclusions, together with daily time and equipment, are stored in the daily
  planning constraints. Planning applies both as hard constraints. **Date:** 2026-11-14

## Q6. LEG-4 access/export vs US-36 (Could)

- **Conflict:** corrected LEG-4 requires "access, correction, export and deletion" (erasure ≤30 days,
  backups ≤90 days). The only export story, US-36 (CSV), is Could; no Must story covers export.
- **Options:** (a) "access" = existing authenticated GET endpoints; export deferred with a note;
  (b) minimal JSON export of the user's records as part of US-04 / LEG-4;
  (c) BA authors amend LEG-4 or US-36 priority.
- **Decision:** **AGREED — (b).** A minimal JSON export of the authenticated user's own records,
  traced to LEG-4. This does not implement US-36 (CSV export, Could). **Date:** 2026-11-14

## Q7. LEG-2 consent records

- **Gap:** LEG-2 — "where health-data consent is relied upon, obtain explicit, separately recorded
  and versioned consent"; §2.8 proposes Art. 9(2)(a) explicit consent. No story or entity covers it.
- **Options:** (a) a consent record (user, notice/consent version, timestamp) in `identity`, traced
  to LEG-2, captured at registration; (b) document that the MVP shows a privacy notice only (weak,
  since Art. 9 applies to health data).
- **Decision:** **AGREED — (a).** Consent is stored as a separate record with the consent/notice
  version and the time it was given, traced to LEG-2. **Date:** 2026-11-14

## Q8. Minimum user age (GDPR Art. 8)

- **Gap:** corrected §2.8 mentions national consent ages (13–16) and parental authorisation for
  children; no story defines an age rule.
- **Options:** (a) age self-declaration (≥16) at registration; (b) documented assumption
  "adults only" in terms/privacy notice, no field stored (LEG-1 data minimisation).
- **Decision:** **AGREED.** For the MVP, registration is restricted to adults. The exact mechanism
  (e.g. age confirmation at registration) is specified together with US-01, respecting LEG-1.
  **Date:** 2026-11-14

## Q9. Module boundaries vs Fig. B.4 / Fig. B.12

- Fig. B.4 sends actual events to `RecoveryController`; in CLAUDE.md actual events are logged by
  `nutrition` (US-06) and `activity` (US-13), and `recovery` reacts to them.
- Fig. B.12 shows "Auth & Profile" as one box and has no separate `planning` or `shared` module;
  CLAUDE.md splits `identity`/`profile` and adds `planning` (daily plan, items, versioning) and
  `shared`.
- **Proposal:** keep the CLAUDE.md split (it keeps plan versioning in one owner and recovery
  separate, as the BA requires) and treat Fig. B.4's controller as the logical entry point.
- **Decision:** **AGREED.** Keep the module split from CLAUDE.md. **Date:** 2026-11-14

## Q10. Day summary content (US-20)

- **Ambiguity:** Table 2.8 — `GET /api/v1/days/{date}/summary` returns "plan, nutrition/activity
  totals, **history summary**"; US-20 acceptance criteria list only planned/actual nutrition,
  remaining totals, activity and the **active plan version**. History browsing (US-21) is Should.
- **Options:** (a) follow US-20: active plan version only; (b) include a minimal "number of versions /
  last decision" field.
- **Recommendation:** (a).
- **Decision:** **AGREED — (a).** The day summary follows the US-20 acceptance criteria (planned and
  actual nutrition, remaining totals, activity, active plan version); no history browsing.
  **Date:** 2026-11-14

## Q11. PostgreSQL version

- Project uses PostgreSQL 17 (Compose, Testcontainers). BA reference [23] cites the PostgreSQL 18
  documentation; Table 2.4 does not pin a version.
- **Options:** (a) keep 17, BA authors adjust the citation; (b) move the project to 18.
- **Decision:** **AGREED — (a).** Keep PostgreSQL 17. **Date:** 2026-11-14

## Q12. What does EDIT mean in US-18?

- **Ambiguity:** US-18 and Fig. B.4 allow ACCEPT / EDIT / REJECT, and CLAUDE.md requires 400 for an
  "invalid edit", but the BA does not define what the user may edit.
- **Options:** (a) the user selects a non-empty subset of the proposal's changes (each change keeps its reason);
  (b) the user may also change values of a proposed item (e.g. another meal or duration), which must then be
  re-validated against hard constraints; (c) EDIT = the user builds a manual replacement (US-10/US-14 flow).
- **Provisional implementation (database):** (a). `apply_recovery_decision(..., 'EDIT', baseVersion,
  selectedChangeIds)` applies only the selected changes; an empty, duplicated or foreign selection -> `VY400`
  (HTTP 400). Option (b) can be added later without schema changes to existing tables.
- **BA check (2026-11-14) - (a) alone does NOT fully match the BA:**
  - Fig. B.10 (recovery proposal layout, US-16-US-18) shows a separate **"Edit"** action on *each* proposed
    change (e.g. "Smaller serving · 610 kcal", "Brisk walking · 25 min"), i.e. editing the proposed item itself.
  - §1 ("the recovery interface must ... allow editing"), §1.4 ("VEYA must expose editable values") and
    Table 2.8 ("400 invalid edit") point to user-modified values that the server must validate.
  - US-18, UC-01 step 7 and Fig. B.2/B.4/B.5 only name EDIT; none of them limits it to choosing a subset.
  - Nothing in the BA contradicts (b); subset selection can be expressed as part of (b) (unchanged item kept).
- **Decision:** **AGREED — (b), which includes subset selection.** **Date:** 2026-12-09
  - EDIT carries exactly one choice per proposed change: `APPLY` or `SKIP`. A skipped change keeps the original
    item (an ADD is not added); at least one change must be applied (skipping everything is a REJECT).
  - An applied **meal** change may use another catalogue meal **of the same meal slot**, a **portion** of
    25–200 % of the catalogue serving, and another planned time. Planned kcal/macros are the catalogue values scaled
    by the portion; the client never sends nutrition values.
  - An applied **workout** change may use another catalogue exercise, a duration (1–600 min) and another time.
  - A REMOVE change takes no values (APPLY removes the item, SKIP keeps it).
  - Every edited value is re-validated against the same hard constraints as US-16 (exclusions, available time,
    equipment); invalid edits -> 400 `INVALID_EDIT` with field errors, nothing stored.
  - Ownership and baseVersion are checked again under the plan row lock (stale -> 409, NFR-10); the decision, the
    per-change choices (`recovery_decision_edit`) and the new plan version (`RECOVERY_EDITED`) are saved in one
    transaction (NFR-09) by `apply_recovery_edit` (migration V11). The provisional subset-only path of
    `apply_recovery_decision` (V7) stays in the database but is no longer used by the API.

## Q13. How is adulthood confirmed (mechanism for Q8)?

- **Gap:** Q8 restricts MVP registration to adults; the mechanism was left for US-01.
- **Options:** (a) explicit confirmation checkbox, stored as a timestamp; (b) birth date with an age check
  (more data than needed, LEG-1); (c) no stored evidence, terms of use only.
- **Decision:** **AGREED — (a).** Registration requires an explicit confirmation that the user is at least 18;
  it is stored as `app_user.adult_confirmed_at timestamptz NOT NULL` (registration without it is rejected by the
  database). No date of birth is stored (LEG-1). **Date:** 2026-11-14

---

## Q14. A planned meal confirmed as eaten without a diary entry

- **Gap:** US-15 makes "a confirmed meal differs from its planned value by >= 200 kcal" a significant deviation, but
  the BA does not say what the actual value of a confirmed meal is when the user logged no food for it. Found by the
  P2 E2E tests (2026-12-10).
- **Current behaviour (V7 `evaluate_meal_deviation`):** actual = sum of the linked diary entries, **0 kcal when there
  are none**. "Confirm eaten" on a planned 426 kcal breakfast without a diary entry therefore records a -426 kcal
  deviation and asks for recovery, although the user most likely ate the meal as planned.
- **Options:** (a) keep: confirmation without logged food means 0 kcal; the client should ask for the food first;
  (b) no linked entries = eaten as planned (actual = planned, no deviation); (c) the client creates a diary entry with
  the planned values when the user confirms a meal without one (US-07 / NFR-07 "recent meal in <= 3 actions").
- **Decision:** **AGREED — "missing nutrition data is UNKNOWN, not ZERO"** (none of options a–c as written).
  **Date:** 2026-12-15.
  - A planned meal may be confirmed as eaten (COMPLETED) without a diary entry. No KCAL_DIFFERENCE deviation is
    derived from the missing entry, and no diary entry is created for it (nothing is invented).
  - The client shows that the meal's nutrition was not recorded and offers to log it.
  - Entries can be linked to the confirmed meal later; from the first linked entry on, the sum of the entries is
    compared with the plan as before (US-15 rule 1, 200 kcal), also after a later plan version (entries are counted
    per logical item). An entry of 0 kcal is a recorded value and is evaluated.
  - SKIPPED/MISSED and constraint deviations are unchanged; recovery still uses confirmed diary facts only, so an
    unrecorded meal contributes nothing to "consumed".
  - Implemented in V13 (`evaluate_meal_deviation`), tests `UnrecordedMealNutritionTests`,
    `PlanningApiTests.confirmWithoutDiaryEntry`.
  - Known consequence: the deviation is evaluated after each entry, so when a confirmed meal is logged in several
    entries, an entry that alone crosses the 200 kcal threshold records the deviation before the remaining entries
    are added. Logging before confirming avoids this (the UI offers "Log what I ate" first).

---

## Known implementation gaps (not contradictions — planned work)

| Requirement | Current state |
|---|---|
| US-33 / NFR-16: CI runs coverage checks and an e2e recovery flow | CI runs build + tests only |
| US-32 / NFR-17: one Compose startup launches **API** and PostgreSQL | Compose starts PostgreSQL only |
| NFR-14: RFC 9457 Problem Details with stable `code` | Spring default error JSON |
| NFR-18: request IDs in logs/responses | not present |
| US-01 / US-30 / NFR-08: authentication, ownership checks | no Spring Security yet (the database already checks ownership inside its routines/triggers, see `docs/database/`) |
| US-29 / NFR-15: OpenAPI contract and typed TS client | no OpenAPI yet; location of the shared spec to be agreed |
