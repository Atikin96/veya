package com.veya.db;

import static org.assertj.core.api.Assertions.assertThat;

import com.veya.VeyaTestDatabase;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * V14: timestamps written by the database never move backwards relative to their row. {@code now()} is the start
 * time of the transaction, so it can be earlier than a stored value when the wall clock is stepped back or when the
 * updating transaction started before the row was last written. Both situations are reproduced deterministically
 * without touching any clock: a row is stored with timestamps ahead of the updating transaction's {@code now()}
 * (exactly the state a backward clock step leaves behind), and real overlapping transactions are run on two
 * connections. Before V14 every scenario below failed with SQLSTATE 23514 (API: 400 VALIDATION_FAILED).
 */
@DisplayName("V14: monotonic updated_at / resolved_at under clock steps and overlapping transactions")
class MonotonicTimestampTests extends DatabaseTestSupport {

    /** Timestamp clearly ahead of any transaction in the test (what a backward clock step leaves behind). */
    private static final String AHEAD = "now() + interval '1 hour'";

    private static final List<String> TABLES =
            List.of("app_user", "user_profile", "daily_constraint", "daily_plan", "food_entry", "activity_entry");

    private record Stamps(Instant createdAt, Instant updatedAt) {}

    private record Updated(Instant updatedAt, Instant txNow) {}

    // ------------------------------------------------------------------------------------------
    // Fixtures: one row per affected table, with created_at = updated_at = the given SQL expression
    // ------------------------------------------------------------------------------------------

    /** Inserts a row with created_at = updated_at = {@code stamp}; returns its key (user id for user_profile). */
    private UUID insertRow(String table, String stamp) {
        return insertRow(table, stamp, stamp);
    }

    private UUID insertRow(String table, String created, String updated) {
        UUID id = UUID.randomUUID();
        switch (table) {
            case "app_user" -> app.update(
                    "INSERT INTO app_user (id, email, password_hash, adult_confirmed_at, created_at, updated_at) "
                            + "VALUES (?, ?, ?, now(), " + created + ", " + updated + ")",
                    id,
                    "user-" + id + "@example.org",
                    DUMMY_HASH);
            case "user_profile" -> {
                // createUser() also stores a profile; this row needs its own timestamps, so the user has none yet.
                app.update(
                        "INSERT INTO app_user (id, email, password_hash, adult_confirmed_at) VALUES (?, ?, ?, now())",
                        id,
                        "user-" + id + "@example.org",
                        DUMMY_HASH);
                app.update(
                        "INSERT INTO user_profile (user_id, goal_code, energy_target_kcal, protein_target_g, fat_target_g,"
                                + " carbs_target_g, created_at, updated_at) VALUES (?, 'MAINTAIN_WEIGHT', 1900, 100, 65, 230, "
                                + created + ", " + updated + ")",
                        id);
            }
            case "daily_constraint" -> app.update(
                    "INSERT INTO daily_constraint (id, user_id, constraint_date, available_time_min, created_at, updated_at)"
                            + " VALUES (?, ?, ?, 120, " + created + ", " + updated + ")",
                    id,
                    createUser(),
                    DAY);
                // The application cannot insert plans (only create_plan_version can); the administrator stores the row.
            case "daily_plan" -> admin.update(
                    "INSERT INTO daily_plan (id, user_id, plan_date, created_at, updated_at) VALUES (?, ?, ?, "
                            + created + ", " + updated + ")",
                    id,
                    createUser(),
                    DAY);
            case "food_entry" -> app.update(
                    "INSERT INTO food_entry (id, user_id, entry_date, meal_slot_code, input_source, food_name, portion_g,"
                            + " kcal, protein_g, fat_g, carbs_g, created_at, updated_at) VALUES (?, ?, ?, 'LUNCH', 'MANUAL',"
                            + " 'Test meal', 300, 600, 30, 20, 70, " + created + ", " + updated + ")",
                    id,
                    createUser(),
                    DAY);
            case "activity_entry" -> app.update(
                    "INSERT INTO activity_entry (id, user_id, entry_date, exercise_id, status, duration_min, created_at,"
                            + " updated_at) VALUES (?, ?, ?, (SELECT min(id) FROM exercise), 'COMPLETED', 30, "
                            + created
                            + ", " + updated + ")",
                    id,
                    createUser(),
                    DAY);
            default -> throw new IllegalArgumentException(table);
        }
        return id;
    }

    private static String keyColumn(String table) {
        return "user_profile".equals(table) ? "user_id" : "id";
    }

    /** An ordinary update of the row as the application role would do it (daily_plan: the real routine). */
    private String updateSql(String table) {
        return switch (table) {
            case "app_user" -> "UPDATE app_user SET email = 'u-' || gen_random_uuid() || '@example.org' WHERE id = ?";
            case "user_profile" -> "UPDATE user_profile SET energy_target_kcal = energy_target_kcal + 1 WHERE user_id = ?";
            case "daily_constraint" -> "UPDATE daily_constraint SET available_time_min = available_time_min + 1 WHERE id = ?";
            case "daily_plan" -> "UPDATE daily_plan SET recovery_required = recovery_required WHERE id = ?";
            case "food_entry" -> "UPDATE food_entry SET portion_g = portion_g + 1 WHERE id = ?";
            case "activity_entry" -> "UPDATE activity_entry SET duration_min = duration_min + 1 WHERE id = ?";
            default -> throw new IllegalArgumentException(table);
        };
    }

    private Stamps stamps(String table, UUID key) {
        return owner.queryForObject(
                "SELECT created_at, updated_at FROM " + table + " WHERE " + keyColumn(table) + " = ?",
                (rs, n) -> new Stamps(
                        rs.getTimestamp("created_at").toInstant(),
                        rs.getTimestamp("updated_at").toInstant()),
                key);
    }

    /** Runs the update in its own transaction and returns the new updated_at with that transaction's now(). */
    private Updated update(String table, UUID key) {
        // daily_plan: the application role has no UPDATE on daily_plan; its routines run as the owner.
        var jdbc = "daily_plan".equals(table) ? owner : app;
        return jdbc.queryForObject(
                updateSql(table) + " RETURNING updated_at, now() AS tx_now",
                (rs, n) -> new Updated(
                        rs.getTimestamp("updated_at").toInstant(),
                        rs.getTimestamp("tx_now").toInstant()),
                key);
    }

    private static Instant max(Instant a, Instant b) {
        return a.isAfter(b) ? a : b;
    }

    // ------------------------------------------------------------------------------------------
    // updated_at
    // ------------------------------------------------------------------------------------------

    @ParameterizedTest(name = "{0}")
    @ValueSource(
            strings = {"app_user", "user_profile", "daily_constraint", "daily_plan", "food_entry", "activity_entry"})
    @DisplayName("Normal insert and update: updated_at is the transaction's now(), created_at is unchanged")
    void normalUpdate(String table) {
        UUID key = insertRow(table, "now()");
        Stamps before = stamps(table, key);

        Updated updated = update(table, key);

        // In normal operation now() of the later transaction is the largest value, so the old behaviour is kept;
        // the expected value is written as the V14 rule so that the test also holds if the host clock is corrected.
        assertThat(updated.updatedAt()).isEqualTo(max(updated.txNow(), before.updatedAt()));
        Stamps after = stamps(table, key);
        assertThat(after.createdAt()).isEqualTo(before.createdAt());
        assertThat(after.updatedAt()).isAfterOrEqualTo(after.createdAt());
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(
            strings = {"app_user", "user_profile", "daily_constraint", "daily_plan", "food_entry", "activity_entry"})
    @DisplayName("Consecutive updates: updated_at never decreases and equals GREATEST(now(), previous updated_at)")
    void consecutiveUpdates(String table) {
        UUID key = insertRow(table, "now()");
        Instant previous = stamps(table, key).updatedAt();

        for (int i = 0; i < 5; i++) {
            Updated updated = update(table, key);
            assertThat(updated.updatedAt()).isEqualTo(max(updated.txNow(), previous));
            assertThat(updated.updatedAt()).isAfterOrEqualTo(previous);
            previous = updated.updatedAt();
        }
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(
            strings = {"app_user", "user_profile", "daily_constraint", "daily_plan", "food_entry", "activity_entry"})
    @DisplayName("Stored timestamps ahead of now() (clock stepped back): the update succeeds and keeps updated_at")
    void rowAheadOfTransaction(String table) {
        UUID key = insertRow(table, AHEAD);
        Stamps before = stamps(table, key);

        Updated updated = update(table, key);

        assertThat(updated.txNow()).isBefore(before.updatedAt()); // the situation that failed before V14
        assertThat(updated.updatedAt()).isEqualTo(before.updatedAt());
        Stamps after = stamps(table, key);
        assertThat(after.createdAt()).isEqualTo(before.createdAt());
        assertThat(after.updatedAt()).isAfterOrEqualTo(after.createdAt());
    }

    @Test
    @DisplayName("E2E failure path 1: create_plan_version on a plan row written 'later' advances current_version_no")
    void createPlanVersionOnPlanAhead() {
        UUID planId = insertRow("daily_plan", AHEAD);
        UUID userId = owner.queryForObject("SELECT user_id FROM daily_plan WHERE id = ?", UUID.class, planId);
        Stamps before = stamps("daily_plan", planId);

        Plan plan = createPlan(userId, DAY); // create_plan_version -> UPDATE daily_plan SET current_version_no

        assertThat(planId(plan)).isEqualTo(planId);
        assertThat(currentVersion(plan)).isEqualTo(1);
        assertThat(stamps("daily_plan", planId).updatedAt()).isEqualTo(before.updatedAt());
    }

    @Test
    @DisplayName("E2E failure path 2: a deviation sets recoveryRequired on a plan row written 'later'")
    void deviationOnPlanAhead() {
        UUID planId = insertRow("daily_plan", AHEAD);
        UUID userId = owner.queryForObject("SELECT user_id FROM daily_plan WHERE id = ?", UUID.class, planId);
        Plan plan = createPlan(userId, DAY);

        causeDeviation(plan); // status COMPLETED -> deviation_event -> UPDATE daily_plan SET recovery_required

        assertThat(recoveryRequired(plan)).isTrue();
        assertThat(openDeviations(plan)).isEqualTo(1);
    }

    @Test
    @DisplayName("Overlapping transactions: a transaction that started before the row was written can update it")
    void transactionStartedBeforeRowWasWritten() throws SQLException {
        try (Connection t1 = appConnection()) {
            t1.setAutoCommit(false);
            Instant t1Now = txNow(t1); // pins now() of T1

            // T2 (committed, other connection) writes the row after T1 started: its timestamps are later than T1's
            // now(). They are set explicitly so that the order does not depend on the host clock.
            UUID key = insertRow("food_entry", "'" + t1Now.plusSeconds(1) + "'::timestamptz");

            Instant updatedAt;
            try (PreparedStatement ps = t1.prepareStatement(updateSql("food_entry") + " RETURNING updated_at")) {
                ps.setObject(1, key);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    updatedAt = rs.getTimestamp(1).toInstant();
                }
            }
            t1.commit();

            assertThat(updatedAt).isEqualTo(t1Now.plusSeconds(1));
            Stamps after = stamps("food_entry", key);
            assertThat(after.updatedAt()).isAfterOrEqualTo(after.createdAt());
        }
    }

    @Test
    @DisplayName("Overlapping transactions: the older transaction never moves updated_at back behind a newer update")
    void olderTransactionUpdatesAfterNewerOne() throws SQLException {
        UUID key = insertRow("user_profile", "now()");
        try (Connection t1 = appConnection()) {
            t1.setAutoCommit(false);
            Instant t1Now = txNow(t1);

            // T2 updates and commits; its updated_at is at least its own now() and the earlier value.
            Updated t2 = update("user_profile", key);

            Instant t1UpdatedAt;
            try (PreparedStatement ps = t1.prepareStatement(updateSql("user_profile") + " RETURNING updated_at")) {
                ps.setObject(1, key);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    t1UpdatedAt = rs.getTimestamp(1).toInstant();
                }
            }
            t1.commit();

            assertThat(t1UpdatedAt).isEqualTo(max(t1Now, t2.updatedAt()));
            assertThat(t1UpdatedAt).isAfterOrEqualTo(t2.updatedAt());
        }
    }

    // ------------------------------------------------------------------------------------------
    // deviation_event.resolved_at
    // ------------------------------------------------------------------------------------------

    @Test
    @DisplayName("ACCEPT resolves a deviation detected 'later' than its transaction: resolved_at = detected_at")
    void resolveDeviationDetectedAhead() {
        Plan plan = createPlan();
        causeDeviation(plan);
        // A rule-3 deviation stored with a detection time ahead of the deciding transaction (clock step).
        UUID deviation = UUID.randomUUID();
        app.update(
                "INSERT INTO deviation_event (id, daily_plan_id, deviation_type, details, detected_at) "
                        + "VALUES (?, ?, 'CONSTRAINT_INFEASIBLE', 'Time no longer fits', " + AHEAD + ")",
                deviation,
                planId(plan));
        UUID proposal = createProposal(plan, 1);
        addReplaceMeal(proposal, 1, plan.dinner(), "Tofu vegetable stir-fry");

        Integer newVersion = decide(plan.userId(), proposal, "ACCEPT", 1, null);

        assertThat(newVersion).isEqualTo(2);
        Map<String, Object> row =
                owner.queryForMap("SELECT detected_at, resolved_at FROM deviation_event WHERE id = ?", deviation);
        assertThat(row.get("resolved_at")).isEqualTo(row.get("detected_at"));
        assertThat(openDeviations(plan)).isZero();
        assertThat(recoveryRequired(plan)).isFalse();
    }

    @Test
    @DisplayName("Normal resolution keeps resolved_at = now(); a second resolution is still rejected (guard kept)")
    void normalResolutionAndGuard() {
        Plan plan = createPlan();
        causeDeviation(plan);
        UUID proposal = createProposal(plan, 1);
        addReplaceMeal(proposal, 1, plan.dinner(), "Tofu vegetable stir-fry");
        decide(plan.userId(), proposal, "ACCEPT", 1, null);

        List<Map<String, Object>> rows = owner.queryForList(
                "SELECT id, detected_at, resolved_at FROM deviation_event WHERE daily_plan_id = ?", planId(plan));
        assertThat(rows).isNotEmpty();
        rows.forEach(r -> assertThat(((Timestamp) r.get("resolved_at")).toInstant())
                .isAfterOrEqualTo(((Timestamp) r.get("detected_at")).toInstant()));

        assertSqlState(
                "VY001",
                () -> owner.update(
                        "UPDATE deviation_event SET resolved_at = now() WHERE id = ?",
                        rows.getFirst().get("id")));
    }

    /** One unresolved deviation of a fresh plan (rule 3), detected now. */
    private UUID unresolvedDeviation() {
        Plan plan = createPlan();
        causeDeviation(plan); // also sets recoveryRequired, which a CONSTRAINT_INFEASIBLE event needs (version >= 1)
        UUID id = UUID.randomUUID();
        app.update(
                "INSERT INTO deviation_event (id, daily_plan_id, deviation_type, details) "
                        + "VALUES (?, ?, 'CONSTRAINT_INFEASIBLE', 'Time no longer fits')",
                id,
                planId(plan));
        return id;
    }

    private Timestamp resolvedAt(UUID deviation) {
        return owner.queryForObject("SELECT resolved_at FROM deviation_event WHERE id = ?", Timestamp.class, deviation);
    }

    @Test
    @DisplayName(
            "NULL: an unresolved deviation stays unresolved; updates that keep resolved_at NULL are still rejected")
    void unresolvedStaysUnresolved() {
        UUID deviation = unresolvedDeviation();

        assertSqlState(
                "VY001", () -> owner.update("UPDATE deviation_event SET resolved_at = NULL WHERE id = ?", deviation));
        assertSqlState(
                "VY001", () -> owner.update("UPDATE deviation_event SET details = 'changed' WHERE id = ?", deviation));

        assertThat(resolvedAt(deviation)).isNull();
    }

    @Test
    @DisplayName("NULL: the trigger fires only for a non-NULL resolved_at and runs after the resolve-once guard")
    void triggerDefinition() {
        String definition = owner.queryForObject(
                """
                SELECT pg_get_triggerdef(t.oid) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                WHERE c.relname = 'deviation_event' AND t.tgname = 'deviation_event_resolved_not_before_detected'""",
                String.class);
        assertThat(definition)
                .contains("BEFORE UPDATE OF resolved_at ON veya.deviation_event")
                .contains("WHEN ((new.resolved_at IS NOT NULL))");
        // BEFORE triggers fire in name order: the guard rejects a second or a NULL resolution first.
        assertThat("deviation_event_guard").isLessThan("deviation_event_resolved_not_before_detected");
    }

    @Test
    @DisplayName("NULL: the function alone (no WHEN clause, guard disabled) keeps NULL and clamps only real values")
    void functionBodyHandlesNull() throws SQLException {
        UUID deviation = unresolvedDeviation();
        // Transactional DDL by the owner, always rolled back: nothing outside this transaction sees the change.
        try (Connection c = VeyaTestDatabase.dataSource(
                        VeyaTestDatabase.shared(), VeyaTestDatabase.OWNER_USER, VeyaTestDatabase.OWNER_PASSWORD)
                .getConnection()) {
            c.setAutoCommit(false);
            try (var st = c.createStatement()) {
                st.execute("ALTER TABLE deviation_event DISABLE TRIGGER deviation_event_guard");
                st.execute("ALTER TABLE deviation_event DISABLE TRIGGER deviation_event_resolved_not_before_detected");
                st.execute("CREATE TRIGGER test_resolved_without_when BEFORE UPDATE ON deviation_event FOR EACH ROW "
                        + "EXECUTE FUNCTION deviation_event_resolved_not_before_detected()");
            }
            // NULL stays NULL (GREATEST(NULL, detected_at) would have resolved the deviation).
            assertThat(updateResolved(c, deviation, "NULL")).isNull();
            // Earlier than detected_at -> raised to detected_at.
            assertThat(updateResolved(c, deviation, "detected_at - interval '1 hour'"))
                    .isEqualTo(detectedAt(c, deviation));
            // Later than detected_at -> kept unchanged.
            Instant later = detectedAt(c, deviation).plusSeconds(3600);
            assertThat(updateResolved(c, deviation, "detected_at + interval '1 hour'"))
                    .isEqualTo(later);
            c.rollback();
        }
        assertThat(resolvedAt(deviation)).isNull();
        Integer triggers = owner.queryForObject(
                "SELECT count(*) FROM pg_trigger WHERE tgname = 'test_resolved_without_when'", Integer.class);
        assertThat(triggers).isZero();
        Integer disabled = owner.queryForObject(
                """
                SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                WHERE c.relname = 'deviation_event' AND NOT t.tgisinternal AND t.tgenabled <> 'O'""",
                Integer.class);
        assertThat(disabled).isZero();
    }

    @Test
    @DisplayName("Explicit resolution: earlier than detected_at is raised, later is kept, a second one is rejected")
    void explicitResolution() {
        UUID early = unresolvedDeviation();
        owner.update("UPDATE deviation_event SET resolved_at = detected_at - interval '1 hour' WHERE id = ?", early);
        Map<String, Object> e =
                owner.queryForMap("SELECT detected_at, resolved_at FROM deviation_event WHERE id = ?", early);
        assertThat(e.get("resolved_at")).isEqualTo(e.get("detected_at"));

        UUID late = unresolvedDeviation();
        owner.update("UPDATE deviation_event SET resolved_at = detected_at + interval '1 hour' WHERE id = ?", late);
        Boolean kept = owner.queryForObject(
                "SELECT resolved_at = detected_at + interval '1 hour' FROM deviation_event WHERE id = ?",
                Boolean.class,
                late);
        assertThat(kept).isTrue();

        assertSqlState(
                "VY001", () -> owner.update("UPDATE deviation_event SET resolved_at = now() WHERE id = ?", late));
        assertSqlState("VY001", () -> owner.update("UPDATE deviation_event SET resolved_at = NULL WHERE id = ?", late));
    }

    private static Instant updateResolved(Connection c, UUID deviation, String value) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement(
                "UPDATE deviation_event SET resolved_at = " + value + " WHERE id = ? RETURNING resolved_at")) {
            ps.setObject(1, deviation);
            try (ResultSet rs = ps.executeQuery()) {
                assertThat(rs.next()).isTrue();
                Timestamp t = rs.getTimestamp(1);
                return t == null ? null : t.toInstant();
            }
        }
    }

    private static Instant detectedAt(Connection c, UUID deviation) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement("SELECT detected_at FROM deviation_event WHERE id = ?")) {
            ps.setObject(1, deviation);
            try (ResultSet rs = ps.executeQuery()) {
                assertThat(rs.next()).isTrue();
                return rs.getTimestamp(1).toInstant();
            }
        }
    }

    // ------------------------------------------------------------------------------------------
    // Constraints, routine properties and privileges are preserved
    // ------------------------------------------------------------------------------------------

    @Test
    @DisplayName("All timestamp CHECK constraints still exist, are validated and still reject inconsistent rows")
    void constraintsPreserved() {
        List<String> validated = owner.queryForList(
                """
                SELECT c.conname FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
                WHERE n.nspname = 'veya' AND c.contype = 'c' AND c.convalidated
                  AND c.conname IN ('app_user_updated_after_created', 'user_profile_updated_after_created',
                                    'daily_constraint_updated_after_created', 'daily_plan_updated_after_created',
                                    'food_entry_updated_after_created', 'activity_entry_updated_after_created',
                                    'user_consent_withdrawn_after_granted', 'deviation_event_resolved_after_detected')
                ORDER BY c.conname""",
                String.class);
        assertThat(validated).hasSize(8);

        // An INSERT that states updated_at < created_at is still rejected (the trigger only runs on UPDATE).
        for (String table : TABLES) {
            assertSqlState("23514", () -> insertRow(table, "now()", "now() - interval '1 second'"));
        }
    }

    @Test
    @DisplayName("set_updated_at keeps owner, invoker security, search_path, privileges and its six triggers")
    void routinePropertiesPreserved() {
        Map<String, Object> fn = owner.queryForMap(
                """
                SELECT pg_get_userbyid(p.proowner) AS owner, p.prosecdef, array_to_string(p.proconfig, ',') AS config,
                       has_function_privilege('veya_app', p.oid, 'EXECUTE') AS app_exec,
                       has_function_privilege('veya_readonly', p.oid, 'EXECUTE') AS readonly_exec,
                       p.proacl::text AS acl
                FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'veya' AND p.proname = 'set_updated_at'""");
        assertThat(fn.get("owner")).isEqualTo("veya_owner");
        assertThat(fn.get("prosecdef")).isEqualTo(false);
        assertThat(fn.get("config")).isEqualTo("search_path=veya, pg_temp");
        assertThat(fn.get("app_exec")).isEqualTo(false);
        assertThat(fn.get("readonly_exec")).isEqualTo(false);

        List<String> triggers = owner.queryForList(
                """
                SELECT c.relname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid
                WHERE p.proname = 'set_updated_at' AND NOT t.tgisinternal AND t.tgenabled = 'O' ORDER BY c.relname""",
                String.class);
        assertThat(triggers).containsExactlyElementsOf(TABLES.stream().sorted().toList());

        Map<String, Object> resolved = owner.queryForMap(
                """
                SELECT pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.proacl::text AS acl
                FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'veya' AND p.proname = 'deviation_event_resolved_not_before_detected'""");
        assertThat(resolved.get("owner")).isEqualTo("veya_owner");
        assertThat(resolved.get("prosecdef")).isEqualTo(false);
        assertThat(resolved.get("acl")).isEqualTo(fn.get("acl")); // same privileges as the other trigger functions
    }

    // ------------------------------------------------------------------------------------------

    private static Connection appConnection() throws SQLException {
        return VeyaTestDatabase.dataSource(
                        VeyaTestDatabase.shared(), VeyaTestDatabase.APP_USER, VeyaTestDatabase.APP_PASSWORD)
                .getConnection();
    }

    private static Instant txNow(Connection connection) throws SQLException {
        try (PreparedStatement ps = connection.prepareStatement("SELECT now()");
                ResultSet rs = ps.executeQuery()) {
            rs.next();
            return rs.getTimestamp(1).toInstant();
        }
    }
}
