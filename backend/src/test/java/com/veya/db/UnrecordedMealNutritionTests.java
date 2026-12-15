package com.veya.db;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * Q14 (agreed): missing nutrition data is UNKNOWN, not ZERO. A meal confirmed as eaten without a linked diary entry
 * raises no kcal deviation; once entries are recorded (also later) US-15 rule 1 applies normally.
 */
@DisplayName("Q14: a confirmed meal without recorded nutrition (V13 evaluate_meal_deviation)")
class UnrecordedMealNutritionTests extends DatabaseTestSupport {

    private static final String INSERT_ENTRY =
            """
            INSERT INTO food_entry (user_id, entry_date, meal_slot_code, input_source, plan_item_id,
                                    food_name, portion_g, kcal, protein_g, fat_g, carbs_g)
            SELECT ?, ?, a.meal_slot_code, 'MANUAL', a.plan_item_id, 'Logged food', 100, ?, 0, 0, 0
            FROM v_active_plan_item a WHERE a.item_key = ?""";

    private void logKcal(Plan plan, UUID itemKey, BigDecimal kcal) {
        assertThat(app.update(INSERT_ENTRY, plan.userId(), plan.date(), kcal, itemKey))
                .isOne();
    }

    private List<String> deviationTypes(Plan plan) {
        return app.queryForList(
                "SELECT deviation_type FROM deviation_event WHERE daily_plan_id = ? ORDER BY deviation_type",
                String.class,
                planId(plan));
    }

    private BigDecimal kcalDifference(Plan plan) {
        return app.queryForObject(
                "SELECT kcal_difference FROM deviation_event WHERE daily_plan_id = ? AND deviation_type = 'KCAL_DIFFERENCE'",
                BigDecimal.class,
                planId(plan));
    }

    @Test
    @DisplayName("Q14: COMPLETED without any diary entry is allowed and raises no deviation")
    void completedWithoutEntry() {
        Plan plan = createPlan();

        setStatus(plan.lunch(), "COMPLETED");

        assertThat(activeStatus(plan.lunch())).isEqualTo("COMPLETED");
        assertThat(deviationTypes(plan)).isEmpty();
        assertThat(recoveryRequired(plan)).isFalse();
        // nothing is invented: the day's diary stays empty
        assertThat(app.queryForObject(
                        "SELECT count(*) FROM food_entry WHERE user_id = ?", Integer.class, plan.userId()))
                .isZero();
    }

    @Test
    @DisplayName("Q14: a recorded 0 kcal entry is a real value, distinct from a missing entry")
    void zeroKcalIsARealValue() {
        Plan plan = createPlan();
        BigDecimal planned = plannedKcal(plan.lunch());
        logKcal(plan, plan.lunch(), BigDecimal.ZERO);

        setStatus(plan.lunch(), "COMPLETED");

        assertThat(recoveryRequired(plan)).isTrue();
        assertThat(kcalDifference(plan)).isEqualByComparingTo(planned.negate());
    }

    @Test
    @DisplayName("Q14: a late entry over the plan, logged after confirmation, raises the deviation then")
    void lateEntryOverPlan() {
        Plan plan = createPlan();
        BigDecimal planned = plannedKcal(plan.lunch());
        setStatus(plan.lunch(), "COMPLETED");
        assertThat(recoveryRequired(plan)).isFalse();

        logKcal(plan, plan.lunch(), planned.add(BigDecimal.valueOf(250)));

        assertThat(recoveryRequired(plan)).isTrue();
        assertThat(kcalDifference(plan)).isEqualByComparingTo("250");
    }

    @Test
    @DisplayName("Q14: a late entry under the plan by >= 200 kcal raises the deviation")
    void lateEntryUnderPlan() {
        Plan plan = createPlan();
        BigDecimal planned = plannedKcal(plan.lunch());
        setStatus(plan.lunch(), "COMPLETED");

        logKcal(plan, plan.lunch(), planned.subtract(BigDecimal.valueOf(200)));

        assertThat(kcalDifference(plan)).isEqualByComparingTo("-200");
    }

    @Test
    @DisplayName("Q14: a late entry close to the plan raises nothing")
    void lateEntryWithinThreshold() {
        Plan plan = createPlan();
        BigDecimal planned = plannedKcal(plan.lunch());
        setStatus(plan.lunch(), "COMPLETED");

        logKcal(plan, plan.lunch(), planned.add(BigDecimal.valueOf(199)));

        assertThat(deviationTypes(plan)).isEmpty();
        assertThat(recoveryRequired(plan)).isFalse();
    }

    @Test
    @DisplayName("Q14: several late entries are summed; the deviation appears when the recorded total crosses 200 kcal")
    void multipleLateEntriesAreSummed() {
        Plan plan = createPlan();
        BigDecimal planned = plannedKcal(plan.lunch());
        setStatus(plan.lunch(), "COMPLETED");

        logKcal(plan, plan.lunch(), planned.subtract(BigDecimal.valueOf(100))); // total: planned - 100
        assertThat(recoveryRequired(plan)).isFalse();
        logKcal(plan, plan.lunch(), BigDecimal.valueOf(300)); // total: planned + 200

        assertThat(recoveryRequired(plan)).isTrue();
        assertThat(kcalDifference(plan)).isEqualByComparingTo("200");
    }

    @Test
    @DisplayName("Q14: unrelated deviations still work - a skipped workout next to an unrecorded meal")
    void unrelatedDeviationsUnaffected() {
        Plan plan = createPlan();
        setStatus(plan.breakfast(), "COMPLETED"); // no entry
        setStatus(plan.workout(), "SKIPPED");
        setStatus(plan.dinner(), "MISSED");

        assertThat(deviationTypes(plan)).containsExactly("ITEM_MISSED", "ITEM_SKIPPED");
        assertThat(recoveryRequired(plan)).isTrue();
    }

    @Test
    @DisplayName("Q14: entries logged before and after a new plan version count for the same frozen meal")
    void entriesAcrossPlanVersions() {
        Plan plan = createPlan();
        BigDecimal planned = plannedKcal(plan.breakfast());
        logKcal(plan, plan.breakfast(), planned.subtract(BigDecimal.valueOf(150)));
        setStatus(plan.breakfast(), "COMPLETED"); // -150: not significant
        assertThat(recoveryRequired(plan)).isFalse();

        // A replacement creates version 2; the completed breakfast is copied unchanged (frozen, US-16).
        app.queryForObject(
                """
                SELECT create_plan_version(?, ?, 1, 'MEAL_REPLACEMENT', (
                    SELECT jsonb_agg(jsonb_build_object('itemKey', a.item_key, 'itemType', a.item_type,
                               'mealSlot', a.meal_slot_code, 'plannedTime', a.planned_time, 'mealId', a.meal_id,
                               'exerciseId', a.exercise_id, 'kcal', a.planned_kcal, 'proteinG', a.planned_protein_g,
                               'fatG', a.planned_fat_g, 'carbsG', a.planned_carbs_g, 'durationMin', a.duration_min))
                    FROM v_active_plan_item a WHERE a.user_id = ? AND a.plan_date = ? AND a.status = 'PLANNED'))""",
                Integer.class,
                plan.userId(),
                plan.date(),
                plan.userId(),
                plan.date());
        assertThat(currentVersion(plan)).isEqualTo(2);
        assertThat(activeStatus(plan.breakfast())).isEqualTo("COMPLETED");

        // A late correction links to the copy in version 2; the earlier entry (version 1) is still counted.
        logKcal(plan, plan.breakfast(), BigDecimal.valueOf(350)); // total: planned + 200

        assertThat(kcalDifference(plan)).isEqualByComparingTo("200");
        // the earlier entry keeps its original link: history is not rewritten
        assertThat(app.queryForObject(
                        """
                        SELECT count(DISTINCT fe.plan_item_id) FROM food_entry fe
                        JOIN plan_item pi ON pi.id = fe.plan_item_id WHERE pi.item_key = ?""",
                        Integer.class,
                        plan.breakfast()))
                .isEqualTo(2);
    }

    @Test
    @DisplayName("Q14: concurrent entries for one completed meal are evaluated in turn and see each other")
    void concurrentEntriesAreSerialized() throws Exception {
        Plan plan = createPlan();
        BigDecimal planned = plannedKcal(plan.lunch());
        setStatus(plan.lunch(), "COMPLETED");
        // Each entry alone is within 200 kcal of the plan; together they exceed it by planned - 200.
        BigDecimal each = planned.subtract(BigDecimal.valueOf(100));
        DataSource dataSource = app.getDataSource();

        try (Connection first = dataSource.getConnection();
                Connection second = dataSource.getConnection()) {
            first.setAutoCommit(false);
            second.setAutoCommit(false);
            insert(first, plan, each); // holds the plan item lock until commit
            CompletableFuture<Void> blocked = CompletableFuture.runAsync(() -> {
                try {
                    insert(second, plan, each);
                    second.commit();
                } catch (java.sql.SQLException e) {
                    throw new IllegalStateException(e);
                }
            });
            awaitLockWait();
            assertThat(blocked).isNotDone();
            first.commit();
            blocked.get(10, TimeUnit.SECONDS);
        }

        assertThat(recoveryRequired(plan)).isTrue();
        assertThat(kcalDifference(plan)).isEqualByComparingTo(planned.subtract(BigDecimal.valueOf(200)));
    }

    private void insert(Connection connection, Plan plan, BigDecimal kcal) throws java.sql.SQLException {
        try (PreparedStatement st = connection.prepareStatement(INSERT_ENTRY)) {
            st.setObject(1, plan.userId());
            st.setObject(2, plan.date());
            st.setBigDecimal(3, kcal);
            st.setObject(4, plan.lunch());
            assertThat(st.executeUpdate()).isOne();
        }
    }

    /** Waits until the second transaction waits for the row lock taken by evaluate_meal_deviation. */
    private void awaitLockWait() throws InterruptedException {
        for (int i = 0; i < 100; i++) {
            Integer waiting = app.queryForObject(
                    """
                    SELECT count(*) FROM pg_stat_activity
                    WHERE wait_event_type = 'Lock' AND usename = current_user AND query LIKE '%INSERT INTO food_entry%'""",
                    Integer.class);
            if (waiting != null && waiting > 0) {
                return;
            }
            Thread.sleep(50);
        }
        throw new AssertionError("the second transaction never waited for the plan item lock");
    }
}
