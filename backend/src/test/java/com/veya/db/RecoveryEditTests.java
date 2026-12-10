package com.veya.db;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** US-18 EDIT (Q12 option b, V11 apply_recovery_edit): per-change APPLY/SKIP with edited values; NFR-09, NFR-10. */
@DisplayName("Recovery EDIT decisions (apply_recovery_edit)")
class RecoveryEditTests extends DatabaseTestSupport {

    @Autowired
    private DataSource appDataSource;

    private record Scenario(Plan plan, UUID proposal, UUID replaceDinner, UUID addWorkout) {}

    /** UC-01: lunch +250 kcal, proposal replaces the dinner (tofu) and adds a 20-minute circuit. */
    private Scenario scenario() {
        Plan plan = createPlan();
        causeDeviation(plan);
        UUID proposal = createProposal(plan, 1);
        UUID replace = addReplaceMeal(proposal, 1, plan.dinner(), "Tofu vegetable stir-fry");
        UUID add = addWorkout(proposal, 2, "Bodyweight circuit", 20);
        return new Scenario(plan, proposal, replace, add);
    }

    private long mealId(String name) {
        return app.queryForObject("SELECT meal_id FROM v_meal_nutrition WHERE meal_name = ?", Long.class, name);
    }

    private long exerciseId(String name) {
        return app.queryForObject("SELECT id FROM exercise WHERE name = ?", Long.class, name);
    }

    /** Catalogue nutrition of a meal scaled by a portion, as the application computes it. */
    private String appliedMeal(UUID changeId, String meal, String time, int portion) {
        Map<String, Object> n = app.queryForMap(
                "SELECT meal_id, kcal, protein_g, fat_g, carbs_g FROM v_meal_nutrition WHERE meal_name = ?", meal);
        BigDecimal f = BigDecimal.valueOf(portion).movePointLeft(2);
        return """
                {"changeId":"%s","action":"APPLY","mealId":%s,"plannedTime":"%s","portionPercent":%d,\
                "kcal":%s,"proteinG":%s,"fatG":%s,"carbsG":%s}"""
                .formatted(
                        changeId,
                        n.get("meal_id"),
                        time,
                        portion,
                        scaled(n.get("kcal"), f),
                        scaled(n.get("protein_g"), f),
                        scaled(n.get("fat_g"), f),
                        scaled(n.get("carbs_g"), f));
    }

    private static String scaled(Object value, BigDecimal factor) {
        return ((BigDecimal) value)
                .multiply(factor)
                .setScale(1, java.math.RoundingMode.HALF_UP)
                .toPlainString();
    }

    private String appliedWorkout(UUID changeId, String exercise, String time, int minutes) {
        return """
                {"changeId":"%s","action":"APPLY","exerciseId":%d,"plannedTime":"%s","durationMin":%d}"""
                .formatted(changeId, exerciseId(exercise), time, minutes);
    }

    private static String skip(UUID changeId) {
        return "{\"changeId\":\"" + changeId + "\",\"action\":\"SKIP\"}";
    }

    private static String array(String... edits) {
        return "[" + String.join(",", edits) + "]";
    }

    private Integer edit(UUID userId, UUID proposalId, int baseVersion, String edits) {
        return edit(app, userId, proposalId, baseVersion, edits);
    }

    private static Integer edit(JdbcTemplate jdbc, UUID userId, UUID proposalId, int baseVersion, String edits) {
        return jdbc.queryForObject(
                "CALL apply_recovery_edit(?, ?, ?, ?::jsonb, NULL)",
                Integer.class,
                userId,
                proposalId,
                baseVersion,
                edits);
    }

    private int decisions(UUID proposal) {
        return app.queryForObject(
                "SELECT count(*) FROM recovery_decision WHERE proposal_id = ?", Integer.class, proposal);
    }

    private int editRows(UUID proposal) {
        return app.queryForObject(
                """
                SELECT count(*) FROM recovery_decision_edit e JOIN recovery_decision d ON d.id = e.decision_id
                WHERE d.proposal_id = ?""",
                Integer.class,
                proposal);
    }

    private int activeWorkouts(Plan plan, String exercise) {
        return app.queryForObject(
                "SELECT count(*) FROM v_active_plan_item WHERE daily_plan_id = ? AND exercise_name = ?",
                Integer.class,
                planId(plan),
                exercise);
    }

    @Test
    @DisplayName(
            "US-18 EDIT: an edited meal (other dinner, 50 % portion, other time) and an edited workout are applied")
    void editedValuesApplied() {
        Scenario s = scenario();
        Plan plan = s.plan();
        String edits = array(
                appliedMeal(s.replaceDinner(), "Buckwheat with chicken", "19:00:00", 50),
                appliedWorkout(s.addWorkout(), "Brisk walking", "20:45:00", 25));

        Integer newVersion = edit(plan.userId(), s.proposal(), 1, edits);

        assertThat(newVersion).isEqualTo(2);
        assertThat(currentVersion(plan)).isEqualTo(2);
        Map<String, Object> dinner = app.queryForMap(
                "SELECT meal_name, planned_time::text AS t, planned_kcal FROM v_active_plan_item WHERE item_key = ?",
                plan.dinner());
        assertThat(dinner.get("meal_name")).isEqualTo("Buckwheat with chicken"); // same logical item, edited meal
        assertThat(dinner.get("t")).isEqualTo("19:00:00");
        BigDecimal fullKcal = app.queryForObject(
                "SELECT kcal FROM v_meal_nutrition WHERE meal_name = 'Buckwheat with chicken'", BigDecimal.class);
        assertThat((BigDecimal) dinner.get("planned_kcal"))
                .isEqualByComparingTo(scaled(fullKcal, new BigDecimal("0.50")));
        assertThat(activeWorkouts(plan, "Brisk walking")).isEqualTo(1);
        assertThat(activeWorkouts(plan, "Bodyweight circuit")).isZero();
        assertThat(activeStatus(plan.breakfast())).isEqualTo("COMPLETED"); // frozen
        assertThat(activeStatus(plan.lunch())).isEqualTo("COMPLETED"); // frozen
        assertThat(app.queryForObject(
                        """
                        SELECT d.decision || ':' || pv.change_reason
                        FROM recovery_decision d JOIN plan_version pv ON pv.id = d.resulting_version_id
                        WHERE d.proposal_id = ?""",
                        String.class,
                        s.proposal()))
                .isEqualTo("EDIT:RECOVERY_EDITED");
        assertThat(app.queryForList(
                        """
                        SELECT e.action || ':' || e.modified || ':' || coalesce(e.portion_percent::text, '-')
                        FROM recovery_decision_edit e JOIN recovery_change c ON c.id = e.change_id
                        WHERE c.proposal_id = ? ORDER BY c.change_no""",
                        String.class,
                        s.proposal()))
                .containsExactly("APPLY:true:50", "APPLY:true:-");
        assertThat(recoveryRequired(plan)).isFalse();
        assertThat(openDeviations(plan)).isZero();
    }

    @Test
    @DisplayName("US-18 EDIT: a skipped change keeps the original item; the applied one is stored as not modified")
    void skippedChangeKeepsOriginal() {
        Scenario s = scenario();
        Plan plan = s.plan();

        edit(
                plan.userId(),
                s.proposal(),
                1,
                array(skip(s.replaceDinner()), appliedWorkout(s.addWorkout(), "Bodyweight circuit", "20:30:00", 20)));

        assertThat(app.queryForObject(
                        "SELECT meal_name FROM v_active_plan_item WHERE item_key = ?", String.class, plan.dinner()))
                .isEqualTo("Salmon with potatoes");
        assertThat(activeWorkouts(plan, "Bodyweight circuit")).isEqualTo(1);
        assertThat(app.queryForList(
                        """
                        SELECT e.action || ':' || e.modified FROM recovery_decision_edit e
                        JOIN recovery_change c ON c.id = e.change_id WHERE c.proposal_id = ? ORDER BY c.change_no""",
                        String.class,
                        s.proposal()))
                .containsExactly("SKIP:false", "APPLY:false");
    }

    @Test
    @DisplayName("Invalid edits -> VY400 (HTTP 400): no decision, no edit rows and no new version")
    void invalidEdits() {
        Scenario s = scenario();
        UUID user = s.plan().userId();
        Scenario other = scenario();
        String meal = appliedMeal(s.replaceDinner(), "Tofu vegetable stir-fry", "19:30:00", 100);
        String workout = appliedWorkout(s.addWorkout(), "Bodyweight circuit", "20:30:00", 20);

        assertSqlState("VY400", () -> edit(user, s.proposal(), 1, "{}")); // not an array
        assertSqlState("VY400", () -> edit(user, s.proposal(), 1, "[]")); // no choices
        assertSqlState("VY400", () -> edit(user, s.proposal(), 1, array(meal))); // a change without a choice
        assertSqlState("VY400", () -> edit(user, s.proposal(), 1, array(meal, meal, workout))); // twice
        assertSqlState(
                "VY400", () -> edit(user, s.proposal(), 1, array(skip(s.replaceDinner()), skip(s.addWorkout()))));
        assertSqlState(
                "VY400", () -> edit(user, s.proposal(), 1, array(meal, skip(other.addWorkout())))); // other proposal
        assertSqlState(
                "VY400",
                () -> edit(
                        user,
                        s.proposal(),
                        1,
                        array(meal.replace("\"action\":\"APPLY\"", "\"action\":\"MAYBE\""), workout)));
        assertSqlState(
                "VY400",
                () -> edit(
                        user,
                        s.proposal(),
                        1,
                        array(meal.replace("\"portionPercent\":100", "\"portionPercent\":300"), workout)));
        assertSqlState(
                "VY400",
                () -> edit(
                        user,
                        s.proposal(),
                        1,
                        array(meal.replace("\"plannedTime\":\"19:30:00\"", "\"plannedTime\":\"25:99\""), workout)));
        assertSqlState(
                "VY400",
                () -> edit(
                        user,
                        s.proposal(),
                        1,
                        array(
                                appliedWorkout(s.replaceDinner(), "Brisk walking", "19:30:00", 20),
                                workout))); // a workout for a meal change
        assertSqlState(
                "VY400",
                () -> edit(
                        user,
                        s.proposal(),
                        1,
                        array(
                                meal,
                                "{\"changeId\":\"" + s.addWorkout()
                                        + "\",\"action\":\"SKIP\",\"durationMin\":10}"))); // values on a SKIP
        assertSqlState(
                "VY400",
                () -> edit(
                        user,
                        s.proposal(),
                        1,
                        array(meal, workout.replace("\"durationMin\":20", "\"durationMin\":0"))));
        assertSqlState(
                "VY400",
                () -> edit(
                        user,
                        s.proposal(),
                        1,
                        array(
                                meal,
                                workout.replace(
                                        "\"exerciseId\":" + exerciseId("Bodyweight circuit"),
                                        "\"exerciseId\":999999"))));

        assertThat(decisions(s.proposal())).isZero();
        assertThat(versionCount(s.plan())).isEqualTo(1);
        assertThat(recoveryRequired(s.plan())).isTrue();
    }

    @Test
    @DisplayName("NFR-10: stale baseVersion -> VY409; decided once; another user's proposal -> VY404")
    void conflictsAndOwnership() {
        Scenario s = scenario();
        UUID user = s.plan().userId();
        String edits =
                array(skip(s.replaceDinner()), appliedWorkout(s.addWorkout(), "Bodyweight circuit", "20:30:00", 20));

        assertSqlState("VY409", () -> edit(user, s.proposal(), 2, edits));
        assertSqlState("VY404", () -> edit(createUser(), s.proposal(), 1, edits));
        assertSqlState("VY404", () -> edit(user, UUID.randomUUID(), 1, edits));
        assertThat(decisions(s.proposal())).isZero();

        UUID second = createProposal(s.plan(), 1);
        UUID secondChange = addReplaceMeal(second, 1, s.plan().dinner(), "Lentil soup");
        edit(user, s.proposal(), 1, edits);

        assertSqlState("VY409", () -> edit(user, s.proposal(), 1, edits)); // already decided
        assertSqlState(
                "VY409",
                () -> edit(
                        user,
                        second,
                        1,
                        array("{\"changeId\":\"" + secondChange + "\",\"action\":\"APPLY\",\"mealId\":"
                                + mealId("Lentil soup")
                                + ",\"kcal\":1,\"proteinG\":1,\"fatG\":1,\"carbsG\":1}"))); // plan moved on
        assertThat(decisions(second)).isZero();
        assertThat(versionCount(s.plan())).isEqualTo(2);
    }

    @Test
    @DisplayName("Stored choices are immutable and written only through the procedure (least privilege)")
    void editRowsProtected() {
        Scenario s = scenario();
        edit(
                s.plan().userId(),
                s.proposal(),
                1,
                array(skip(s.replaceDinner()), appliedWorkout(s.addWorkout(), "Bodyweight circuit", "20:30:00", 20)));
        assertThat(editRows(s.proposal())).isEqualTo(2);

        assertSqlState("42501", () -> app.update("UPDATE recovery_decision_edit SET modified = true"));
        assertSqlState("42501", () -> app.update("DELETE FROM recovery_decision_edit"));
        assertSqlState(
                "42501",
                () -> app.update(
                        """
                        INSERT INTO recovery_decision_edit (decision_id, change_id, action, modified)
                        SELECT d.id, ?, 'SKIP', false FROM recovery_decision d WHERE d.proposal_id = ?""",
                        s.replaceDinner(),
                        s.proposal()));
        assertSqlState(
                "VY001",
                () -> admin.update(
                        """
                        UPDATE recovery_decision_edit e SET modified = true FROM recovery_decision d
                        WHERE d.id = e.decision_id AND d.proposal_id = ?""",
                        s.proposal()));
        assertSqlState(
                "42501", () -> app.queryForList("SELECT * FROM recovery_edit_rows('[]'::jsonb)")); // helper is internal
    }

    @Test
    @DisplayName("NFR-09: an injected failure while storing the choices rolls back the decision and the new version")
    void injectedFailureLeavesNoPartialPlan() {
        Scenario s = scenario();
        owner.execute(
                """
                CREATE FUNCTION veya.test_fail_edit() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN
                    IF NEW.change_id = '%s' THEN
                        RAISE EXCEPTION 'injected failure' USING ERRCODE = 'VYTST';
                    END IF;
                    RETURN NEW;
                END $$"""
                        .formatted(s.addWorkout()));
        owner.execute(
                """
                CREATE TRIGGER test_fail_edit BEFORE INSERT ON veya.recovery_decision_edit
                FOR EACH ROW EXECUTE FUNCTION veya.test_fail_edit()""");
        try {
            assertSqlState(
                    "VYTST",
                    () -> edit(
                            s.plan().userId(),
                            s.proposal(),
                            1,
                            array(
                                    appliedMeal(s.replaceDinner(), "Buckwheat with chicken", "19:00:00", 75),
                                    appliedWorkout(s.addWorkout(), "Bodyweight circuit", "20:30:00", 20))));
        } finally {
            owner.execute("DROP TRIGGER test_fail_edit ON veya.recovery_decision_edit");
            owner.execute("DROP FUNCTION veya.test_fail_edit()");
        }

        assertThat(currentVersion(s.plan())).isEqualTo(1);
        assertThat(versionCount(s.plan())).isEqualTo(1);
        assertThat(decisions(s.proposal())).isZero();
        assertThat(recoveryRequired(s.plan())).isTrue();
        assertThat(openDeviations(s.plan())).isEqualTo(1);
        assertThat(app.queryForObject(
                        "SELECT meal_name FROM v_active_plan_item WHERE item_key = ?",
                        String.class,
                        s.plan().dinner()))
                .isEqualTo("Salmon with potatoes");
    }

    @Test
    @DisplayName("NFR-10: concurrent EDIT and ACCEPT on the same base version - exactly one wins, the other gets VY409")
    void concurrentEditAndAccept() throws Exception {
        Scenario s = scenario();
        UUID second = createProposal(s.plan(), 1);
        addReplaceMeal(second, 1, s.plan().dinner(), "Lentil soup");
        String edits =
                array(skip(s.replaceDinner()), appliedWorkout(s.addWorkout(), "Bodyweight circuit", "20:30:00", 20));
        TransactionTemplate tx = new TransactionTemplate(new DataSourceTransactionManager(appDataSource));
        CountDownLatch firstHoldsLock = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Integer> first = pool.submit(() -> tx.execute(status -> {
                Integer version = edit(s.plan().userId(), s.proposal(), 1, edits);
                firstHoldsLock.countDown();
                sleep(800); // keep the plan row locked while the competing decision arrives
                return version;
            }));
            Future<Throwable> secondResult = pool.submit(() -> {
                firstHoldsLock.await(10, TimeUnit.SECONDS);
                try {
                    decide(s.plan().userId(), second, "ACCEPT", 1, null); // blocks on the row lock, then sees v2
                    return null;
                } catch (RuntimeException e) {
                    return e;
                }
            });

            assertThat(first.get(15, TimeUnit.SECONDS)).isEqualTo(2);
            Throwable loser = secondResult.get(15, TimeUnit.SECONDS);
            assertThat(loser).isNotNull();
            assertThat(sqlState(loser)).isEqualTo("VY409");
        } finally {
            pool.shutdownNow();
        }
        assertThat(versionCount(s.plan())).isEqualTo(2);
        assertThat(decisions(second)).isZero();
        assertThat(app.queryForObject(
                        "SELECT status FROM v_recovery_proposal_overview WHERE proposal_id = ?",
                        String.class,
                        s.proposal()))
                .isEqualTo("EDITED");
    }

    private static void sleep(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
