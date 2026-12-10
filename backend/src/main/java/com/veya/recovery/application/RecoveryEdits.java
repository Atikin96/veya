package com.veya.recovery.application;

import com.veya.planning.api.HardConstraints;
import com.veya.planning.api.HardConstraints.CatalogExercise;
import com.veya.planning.api.HardConstraints.CatalogMeal;
import com.veya.planning.api.HardConstraints.DayConditions;
import com.veya.planning.api.HardConstraints.Violation;
import com.veya.recovery.infrastructure.RecoveryRepository.ChangeRow;
import com.veya.shared.web.FieldViolation;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * US-18 EDIT (Q12 agreed: option b). The user decides per proposed change: APPLY it - optionally with another meal
 * (same slot) and portion, or another exercise and duration, and another time - or SKIP it. Edited values are checked
 * against the catalogue and the same hard constraints as every other planning feature (US-16: exclusions, time,
 * equipment); planned nutrition is the catalogue value scaled by the portion, never a value typed by the client.
 * Pure function, unit-tested; the database re-checks structure, ownership and version under a row lock.
 */
public final class RecoveryEdits {

    public static final int MIN_PORTION = 25;
    public static final int MAX_PORTION = 200;

    /** One requested choice; null fields mean "as proposed". */
    public record EditRequest(
            UUID changeId,
            String action,
            Long mealId,
            Long exerciseId,
            LocalTime plannedTime,
            Integer durationMin,
            Integer portionPercent) {}

    /** A validated choice with the complete applied item (values null for SKIP and REMOVE). */
    public record ResolvedEdit(
            UUID changeId,
            String action,
            Long mealId,
            Long exerciseId,
            LocalTime plannedTime,
            Integer durationMin,
            Integer portionPercent,
            BigDecimal kcal,
            BigDecimal proteinG,
            BigDecimal fatG,
            BigDecimal carbsG) {

        static ResolvedEdit withoutValues(UUID changeId, String action) {
            return new ResolvedEdit(changeId, action, null, null, null, null, null, null, null, null, null);
        }
    }

    /** Either the resolved edits or the field errors (HTTP 400 INVALID_EDIT). */
    public record Result(List<ResolvedEdit> edits, List<FieldViolation> errors) {
        public boolean valid() {
            return errors.isEmpty();
        }
    }

    private RecoveryEdits() {}

    public static Result resolve(
            List<ChangeRow> changes,
            List<EditRequest> requests,
            List<CatalogMeal> meals,
            List<CatalogExercise> exercises,
            DayConditions day) {
        List<FieldViolation> errors = new ArrayList<>();
        Map<UUID, ChangeRow> byId =
                changes.stream().collect(Collectors.toMap(ChangeRow::changeId, Function.identity()));
        Map<Long, CatalogMeal> mealById = new HashMap<>();
        meals.forEach(m -> mealById.put(m.id(), m));
        Map<Long, CatalogExercise> exerciseById = new HashMap<>();
        exercises.forEach(e -> exerciseById.put(e.id(), e));

        Set<UUID> seen = new HashSet<>();
        List<ResolvedEdit> resolved = new ArrayList<>();
        for (int i = 0; i < requests.size(); i++) {
            EditRequest r = requests.get(i);
            String field = "edits[" + i + "]";
            ChangeRow change = r.changeId() == null ? null : byId.get(r.changeId());
            if (change == null) {
                errors.add(FieldViolation.of(field + ".changeId", "is not a change of this proposal"));
                continue;
            }
            if (!seen.add(r.changeId())) {
                errors.add(FieldViolation.of(field + ".changeId", "is given more than once"));
                continue;
            }
            boolean hasValues = r.mealId() != null
                    || r.exerciseId() != null
                    || r.plannedTime() != null
                    || r.durationMin() != null
                    || r.portionPercent() != null;
            if ("SKIP".equals(r.action()) || "REMOVE".equals(change.changeType())) {
                if (hasValues) {
                    errors.add(FieldViolation.of(
                            field,
                            "SKIP".equals(r.action())
                                    ? "a skipped change takes no values"
                                    : "removing an item takes no values"));
                    continue;
                }
                resolved.add(ResolvedEdit.withoutValues(r.changeId(), r.action()));
            } else if ("MEAL".equals(change.itemType())) {
                ResolvedEdit meal = meal(change, r, field, mealById, day, errors);
                if (meal != null) {
                    resolved.add(meal);
                }
            } else {
                ResolvedEdit workout = workout(change, r, field, exerciseById, day, errors);
                if (workout != null) {
                    resolved.add(workout);
                }
            }
        }
        for (ChangeRow change : changes) {
            if (!seen.contains(change.changeId())) {
                errors.add(
                        FieldViolation.of("edits", "change " + change.changeNo() + " needs a choice: APPLY or SKIP"));
            }
        }
        if (errors.isEmpty() && resolved.stream().noneMatch(e -> "APPLY".equals(e.action()))) {
            errors.add(FieldViolation.of("edits", "apply at least one change, or reject the proposal"));
        }
        return new Result(errors.isEmpty() ? List.copyOf(resolved) : List.of(), List.copyOf(errors));
    }

    private static ResolvedEdit meal(
            ChangeRow change,
            EditRequest r,
            String field,
            Map<Long, CatalogMeal> mealById,
            DayConditions day,
            List<FieldViolation> errors) {
        if (r.exerciseId() != null || r.durationMin() != null) {
            errors.add(FieldViolation.of(field, "a meal takes mealId, portionPercent and plannedTime only"));
            return null;
        }
        long mealId = r.mealId() != null ? r.mealId() : change.mealId();
        CatalogMeal meal = mealById.get(mealId);
        if (meal == null) {
            errors.add(FieldViolation.of(field + ".mealId", "is not a meal of the catalogue"));
            return null;
        }
        if (!meal.fitsSlot(change.mealSlot())) {
            errors.add(FieldViolation.of(
                    field + ".mealId",
                    "'" + meal.name() + "' is not a " + HardConstraints.slotName(change.mealSlot()) + " meal"));
            return null;
        }
        int portion = r.portionPercent() != null ? r.portionPercent() : 100;
        if (portion < MIN_PORTION || portion > MAX_PORTION) {
            errors.add(FieldViolation.of(
                    field + ".portionPercent", "must be between " + MIN_PORTION + " and " + MAX_PORTION));
            return null;
        }
        List<Violation> violations = HardConstraints.check(meal, day);
        if (!violations.isEmpty()) {
            errors.add(
                    FieldViolation.of(field + ".mealId", violations.getFirst().message()));
            return null;
        }
        BigDecimal factor = BigDecimal.valueOf(portion).movePointLeft(2);
        return new ResolvedEdit(
                change.changeId(),
                "APPLY",
                meal.id(),
                null,
                r.plannedTime() != null ? r.plannedTime() : change.plannedTime(),
                null,
                portion,
                scale(meal.kcal(), factor),
                scale(meal.proteinG(), factor),
                scale(meal.fatG(), factor),
                scale(meal.carbsG(), factor));
    }

    private static ResolvedEdit workout(
            ChangeRow change,
            EditRequest r,
            String field,
            Map<Long, CatalogExercise> exerciseById,
            DayConditions day,
            List<FieldViolation> errors) {
        if (r.mealId() != null || r.portionPercent() != null) {
            errors.add(FieldViolation.of(field, "a workout takes exerciseId, durationMin and plannedTime only"));
            return null;
        }
        long exerciseId = r.exerciseId() != null ? r.exerciseId() : change.exerciseId();
        CatalogExercise exercise = exerciseById.get(exerciseId);
        if (exercise == null) {
            errors.add(FieldViolation.of(field + ".exerciseId", "is not an exercise of the catalogue"));
            return null;
        }
        int duration = r.durationMin() != null ? r.durationMin() : change.durationMin();
        if (duration < 1 || duration > 600) {
            errors.add(FieldViolation.of(field + ".durationMin", "must be between 1 and 600"));
            return null;
        }
        List<Violation> violations = HardConstraints.check(exercise, duration, day);
        if (!violations.isEmpty()) {
            errors.add(FieldViolation.of(
                    field + (r.durationMin() != null && r.exerciseId() == null ? ".durationMin" : ".exerciseId"),
                    violations.getFirst().message()));
            return null;
        }
        return new ResolvedEdit(
                change.changeId(),
                "APPLY",
                null,
                exercise.id(),
                r.plannedTime() != null ? r.plannedTime() : change.plannedTime(),
                duration,
                null,
                null,
                null,
                null,
                null);
    }

    /**
     * The JSON array expected by {@code apply_recovery_edit} (V11). Values are UUIDs, the action code, catalogue ids,
     * numbers and times only - no free text - so they are written directly.
     */
    public static String toJson(List<ResolvedEdit> edits) {
        StringBuilder sb = new StringBuilder("[");
        for (ResolvedEdit e : edits) {
            if (sb.length() > 1) {
                sb.append(',');
            }
            sb.append("{\"changeId\":\"")
                    .append(e.changeId())
                    .append("\",\"action\":\"")
                    .append(e.action())
                    .append('"');
            field(sb, "mealId", e.mealId());
            field(sb, "exerciseId", e.exerciseId());
            field(sb, "plannedTime", e.plannedTime() == null ? null : "\"" + e.plannedTime() + "\"");
            field(sb, "durationMin", e.durationMin());
            field(sb, "portionPercent", e.portionPercent());
            field(sb, "kcal", e.kcal() == null ? null : e.kcal().toPlainString());
            field(sb, "proteinG", e.proteinG() == null ? null : e.proteinG().toPlainString());
            field(sb, "fatG", e.fatG() == null ? null : e.fatG().toPlainString());
            field(sb, "carbsG", e.carbsG() == null ? null : e.carbsG().toPlainString());
            sb.append('}');
        }
        return sb.append(']').toString();
    }

    private static void field(StringBuilder sb, String name, Object value) {
        if (value != null) {
            sb.append(",\"").append(name).append("\":").append(value);
        }
    }

    private static BigDecimal scale(BigDecimal value, BigDecimal factor) {
        return value.multiply(factor).setScale(1, RoundingMode.HALF_UP);
    }
}
