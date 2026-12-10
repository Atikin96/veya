package com.veya.recovery.application;

import static com.veya.planning.api.Fixtures.*;
import static org.assertj.core.api.Assertions.assertThat;

import com.veya.planning.api.HardConstraints.CatalogExercise;
import com.veya.planning.api.HardConstraints.CatalogMeal;
import com.veya.planning.api.HardConstraints.DayConditions;
import com.veya.planning.api.PlanQueries.PlanItemView;
import com.veya.recovery.application.RecoveryEdits.EditRequest;
import com.veya.recovery.application.RecoveryEdits.ResolvedEdit;
import com.veya.recovery.application.RecoveryEdits.Result;
import com.veya.recovery.infrastructure.RecoveryRepository.ChangeRow;
import com.veya.shared.web.FieldViolation;
import java.math.BigDecimal;
import java.time.LocalTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

/** US-18 EDIT (Q12 option b): per-change APPLY/SKIP with validated edited values, fixed data, no Spring. */
@Tag("unit")
@DisplayName("RecoveryEdits: EDIT validation and resolution (US-18, US-16)")
class RecoveryEditsTest {

    private static final UUID REPLACE_DINNER = UUID.fromString("00000000-0000-4000-8000-000000000001");
    private static final UUID ADD_WORKOUT = UUID.fromString("00000000-0000-4000-8000-000000000002");
    private static final UUID REMOVE_SNACK = UUID.fromString("00000000-0000-4000-8000-000000000003");

    private static final PlanItemView SALMON_DINNER = mealItem(SALMON, "DINNER", "19:30", "PLANNED");
    private static final PlanItemView SNACK = mealItem(PEANUT_TOAST, "SNACK", "16:00", "PLANNED");

    /** UC-01: dinner replaced by tofu, a 20 min circuit added, the snack removed. */
    private static final List<ChangeRow> CHANGES = List.of(
            mealChange(REPLACE_DINNER, 1, SALMON_DINNER, TOFU),
            workoutChange(ADD_WORKOUT, 2, CIRCUIT, 20),
            removeChange(REMOVE_SNACK, 3, SNACK));

    private static ChangeRow mealChange(UUID id, int no, PlanItemView target, CatalogMeal meal) {
        return new ChangeRow(
                id,
                no,
                "REPLACE",
                target,
                "MEAL",
                target.mealSlot(),
                target.plannedTime(),
                meal.id(),
                meal.name(),
                null,
                null,
                meal.kcal(),
                meal.proteinG(),
                meal.fatG(),
                meal.carbsG(),
                null,
                "INGREDIENT",
                "Fish is not available today.");
    }

    private static ChangeRow workoutChange(UUID id, int no, CatalogExercise exercise, int minutes) {
        return new ChangeRow(
                id,
                no,
                "ADD",
                null,
                "WORKOUT",
                null,
                LocalTime.of(20, 30),
                null,
                null,
                exercise.id(),
                exercise.name(),
                null,
                null,
                null,
                null,
                minutes,
                "TIME",
                "Fits the remaining time.");
    }

    private static ChangeRow removeChange(UUID id, int no, PlanItemView target) {
        return new ChangeRow(
                id,
                no,
                "REMOVE",
                target,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                "NUTRITION",
                "Keeps the day within the target.");
    }

    private static EditRequest apply(UUID change) {
        return new EditRequest(change, "APPLY", null, null, null, null, null);
    }

    private static EditRequest skip(UUID change) {
        return new EditRequest(change, "SKIP", null, null, null, null, null);
    }

    private static Result resolve(DayConditions day, EditRequest... requests) {
        return RecoveryEdits.resolve(CHANGES, List.of(requests), MEALS, EXERCISES, day);
    }

    private static ResolvedEdit edit(Result result, UUID change) {
        return result.edits().stream()
                .filter(e -> e.changeId().equals(change))
                .findFirst()
                .orElseThrow();
    }

    @Test
    @DisplayName("Applying everything as proposed resolves the proposed items with catalogue nutrition")
    void applyAsProposed() {
        Result result = resolve(unrestricted(), apply(REPLACE_DINNER), apply(ADD_WORKOUT), apply(REMOVE_SNACK));

        assertThat(result.valid()).isTrue();
        ResolvedEdit dinner = edit(result, REPLACE_DINNER);
        assertThat(dinner.mealId()).isEqualTo(TOFU.id());
        assertThat(dinner.kcal()).isEqualByComparingTo("565.4");
        assertThat(dinner.portionPercent()).isEqualTo(100);
        assertThat(dinner.plannedTime()).isEqualTo(LocalTime.of(19, 30));
        ResolvedEdit workout = edit(result, ADD_WORKOUT);
        assertThat(workout.exerciseId()).isEqualTo(CIRCUIT.id());
        assertThat(workout.durationMin()).isEqualTo(20);
        assertThat(edit(result, REMOVE_SNACK).mealId()).isNull();
    }

    @Test
    @DisplayName("Fig. B.10 'Smaller serving': another dinner at 50 % portion; nutrition is the catalogue value scaled")
    void editedMealAndPortion() {
        Result result = resolve(
                unrestricted(),
                new EditRequest(REPLACE_DINNER, "APPLY", BUCKWHEAT.id(), null, LocalTime.of(19, 0), null, 50),
                skip(ADD_WORKOUT),
                skip(REMOVE_SNACK));

        assertThat(result.valid()).isTrue();
        ResolvedEdit dinner = edit(result, REPLACE_DINNER);
        assertThat(dinner.mealId()).isEqualTo(BUCKWHEAT.id());
        assertThat(dinner.kcal()).isEqualByComparingTo("223.5"); // 447.0 * 0.5
        assertThat(dinner.proteinG()).isEqualByComparingTo("5.0");
        assertThat(dinner.plannedTime()).isEqualTo(LocalTime.of(19, 0));
        assertThat(edit(result, ADD_WORKOUT).action()).isEqualTo("SKIP");
    }

    @Test
    @DisplayName("Edited workout: another exercise and duration within the available time")
    void editedWorkout() {
        Result result = resolve(
                day(30, Set.of(), Set.of(), Set.of()),
                skip(REPLACE_DINNER),
                new EditRequest(ADD_WORKOUT, "APPLY", null, WALK.id(), null, 25, null),
                skip(REMOVE_SNACK));

        assertThat(result.valid()).isTrue();
        assertThat(edit(result, ADD_WORKOUT).exerciseId()).isEqualTo(WALK.id());
        assertThat(edit(result, ADD_WORKOUT).durationMin()).isEqualTo(25);
    }

    static Stream<Arguments> invalidEdits() {
        DayConditions noFishNoTime = day(30, Set.of(), Set.of("FISH"), Set.of("PEANUT"));
        return Stream.of(
                Arguments.of(
                        "edited meal breaks a day exclusion (INGREDIENT)",
                        noFishNoTime,
                        List.of(
                                new EditRequest(REPLACE_DINNER, "APPLY", SALMON.id(), null, null, null, null),
                                skip(ADD_WORKOUT),
                                skip(REMOVE_SNACK)),
                        "edits[0].mealId"),
                Arguments.of(
                        "edited meal needs more time than available (TIME)",
                        day(10, null, Set.of(), Set.of()),
                        List.of(
                                new EditRequest(REPLACE_DINNER, "APPLY", BUCKWHEAT.id(), null, null, null, null),
                                skip(ADD_WORKOUT),
                                skip(REMOVE_SNACK)),
                        "edits[0].mealId"),
                Arguments.of(
                        "meal of another slot",
                        unrestricted(),
                        List.of(
                                new EditRequest(REPLACE_DINNER, "APPLY", OATMEAL.id(), null, null, null, null),
                                skip(ADD_WORKOUT),
                                skip(REMOVE_SNACK)),
                        "edits[0].mealId"),
                Arguments.of(
                        "unknown meal",
                        unrestricted(),
                        List.of(
                                new EditRequest(REPLACE_DINNER, "APPLY", 999L, null, null, null, null),
                                skip(ADD_WORKOUT),
                                skip(REMOVE_SNACK)),
                        "edits[0].mealId"),
                Arguments.of(
                        "portion out of range",
                        unrestricted(),
                        List.of(
                                new EditRequest(REPLACE_DINNER, "APPLY", null, null, null, null, 300),
                                skip(ADD_WORKOUT),
                                skip(REMOVE_SNACK)),
                        "edits[0].portionPercent"),
                Arguments.of(
                        "exercise values on a meal",
                        unrestricted(),
                        List.of(
                                new EditRequest(REPLACE_DINNER, "APPLY", null, WALK.id(), null, null, null),
                                skip(ADD_WORKOUT),
                                skip(REMOVE_SNACK)),
                        "edits[0]"),
                Arguments.of(
                        "workout longer than the available time (TIME)",
                        noFishNoTime,
                        List.of(
                                skip(REPLACE_DINNER),
                                new EditRequest(ADD_WORKOUT, "APPLY", null, null, null, 45, null),
                                skip(REMOVE_SNACK)),
                        "edits[1].durationMin"),
                Arguments.of(
                        "exercise needs unavailable equipment (EQUIPMENT)",
                        noFishNoTime,
                        List.of(
                                skip(REPLACE_DINNER),
                                new EditRequest(ADD_WORKOUT, "APPLY", null, DUMBBELLS.id(), null, 20, null),
                                skip(REMOVE_SNACK)),
                        "edits[1].exerciseId"),
                Arguments.of(
                        "meal values on a workout",
                        unrestricted(),
                        List.of(
                                skip(REPLACE_DINNER),
                                new EditRequest(ADD_WORKOUT, "APPLY", null, null, null, null, 50),
                                skip(REMOVE_SNACK)),
                        "edits[1]"),
                Arguments.of(
                        "values on a skipped change",
                        unrestricted(),
                        List.of(
                                new EditRequest(REPLACE_DINNER, "SKIP", TOFU.id(), null, null, null, null),
                                apply(ADD_WORKOUT),
                                skip(REMOVE_SNACK)),
                        "edits[0]"),
                Arguments.of(
                        "values on a removal",
                        unrestricted(),
                        List.of(
                                apply(REPLACE_DINNER),
                                skip(ADD_WORKOUT),
                                new EditRequest(REMOVE_SNACK, "APPLY", null, null, LocalTime.NOON, null, null)),
                        "edits[2]"),
                Arguments.of(
                        "change of another proposal",
                        unrestricted(),
                        List.of(apply(UUID.randomUUID()), apply(REPLACE_DINNER), skip(ADD_WORKOUT), skip(REMOVE_SNACK)),
                        "edits[0].changeId"),
                Arguments.of(
                        "the same change twice",
                        unrestricted(),
                        List.of(apply(REPLACE_DINNER), skip(REPLACE_DINNER), skip(ADD_WORKOUT), skip(REMOVE_SNACK)),
                        "edits[1].changeId"),
                Arguments.of(
                        "a change without a choice",
                        unrestricted(),
                        List.of(apply(REPLACE_DINNER), skip(ADD_WORKOUT)),
                        "edits"),
                Arguments.of(
                        "everything skipped (that is a REJECT)",
                        unrestricted(),
                        List.of(skip(REPLACE_DINNER), skip(ADD_WORKOUT), skip(REMOVE_SNACK)),
                        "edits"));
    }

    @ParameterizedTest(name = "invalid edit: {0}")
    @MethodSource("invalidEdits")
    @DisplayName("Invalid edits are rejected with a field error (400 INVALID_EDIT) and nothing is resolved")
    void invalid(String name, DayConditions day, List<EditRequest> requests, String field) {
        Result result = RecoveryEdits.resolve(CHANGES, requests, MEALS, EXERCISES, day);

        assertThat(result.valid()).isFalse();
        assertThat(result.edits()).isEmpty();
        assertThat(result.errors()).extracting(FieldViolation::field).contains(field);
    }

    @Test
    @DisplayName("The JSON for apply_recovery_edit contains only the values of applied items")
    void json() {
        Result result = resolve(
                unrestricted(),
                new EditRequest(REPLACE_DINNER, "APPLY", null, null, null, null, 150),
                skip(ADD_WORKOUT),
                apply(REMOVE_SNACK));

        String json = RecoveryEdits.toJson(result.edits());

        assertThat(json)
                .startsWith("[{\"changeId\":\"" + REPLACE_DINNER + "\",\"action\":\"APPLY\",\"mealId\":8,")
                .contains("\"plannedTime\":\"19:30\"", "\"portionPercent\":150", "\"kcal\":848.1")
                .contains("{\"changeId\":\"" + ADD_WORKOUT + "\",\"action\":\"SKIP\"}")
                .endsWith("{\"changeId\":\"" + REMOVE_SNACK + "\",\"action\":\"APPLY\"}]");
        assertThat(new BigDecimal("565.4").multiply(new BigDecimal("1.5"))).isEqualByComparingTo("848.1");
    }
}
