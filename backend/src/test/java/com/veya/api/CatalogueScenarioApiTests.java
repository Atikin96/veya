package com.veya.api;

import static com.veya.api.PlanningApiTests.itemKey;
import static com.veya.api.PlanningApiTests.path;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.JsonNode;

/**
 * Planning and recovery with the sourced V12 catalogue (141 foods, 56 recipes, 44 exercises): every suggested or
 * recovered item is checked against the catalogue rows in the database, not against expectations in the test
 * (US-03, US-09, US-15-US-19, KPI-1).
 */
class CatalogueScenarioApiTests extends ApiTestSupport {

    private static final String PROPOSALS = "/api/v1/plans/{planId}/recovery-proposals";
    private static final String DECISION = "/api/v1/recovery-proposals/{proposalId}/decision";
    private static final List<String> SLOTS = List.of("BREAKFAST", "LUNCH", "DINNER", "SNACK");

    private final PlanningApiTests planning = new PlanningApiTests();

    private static Set<String> codes(String csv) {
        return csv.isBlank() ? Set.of() : new HashSet<>(Arrays.asList(csv.split(";")));
    }

    private Set<String> ingredientsOfMeal(long mealId) {
        return new HashSet<>(jdbc.queryForList(
                "SELECT unnest(ingredient_codes) FROM veya.v_meal_nutrition WHERE meal_id = ?", String.class, mealId));
    }

    private int prepTime(long mealId) {
        return jdbc.queryForObject("SELECT prep_time_min FROM veya.meal WHERE id = ?", Integer.class, mealId);
    }

    private Set<String> equipmentOf(long exerciseId) {
        return new HashSet<>(jdbc.queryForList(
                "SELECT equipment_code FROM veya.exercise_equipment WHERE exercise_id = ?", String.class, exerciseId));
    }

    @ParameterizedTest(name = "permanent exclusions [{0}]")
    @ValueSource(
            strings = {
                "FISH;SHELLFISH",
                "PEANUT;TREE_NUT",
                "MILK",
                "GLUTEN;WHEAT",
                "EGG;SOY",
                "CHICKEN;BEEF;PORK;TURKEY;FISH;SHELLFISH"
            })
    @DisplayName("US-09/US-03: a suggested day menu avoids every permanent exclusion and fits the target range")
    void suggestionsRespectExclusions(String exclusions) {
        TestUser user = newUser("excl");
        Set<String> excluded = codes(exclusions);
        expect(200, "PUT", "/api/v1/me/profile", user.token(), ProfileApiTests.profile(1900, List.copyOf(excluded)));

        JsonNode suggestion = expect(
                        200,
                        "POST",
                        "/api/v1/meal-plan-suggestions",
                        user.token(),
                        Map.of("date", "2026-11-17", "mealSlots", SLOTS))
                .json();

        assertThat(suggestion.get("items").size()).isEqualTo(4);
        for (JsonNode item : suggestion.get("items")) {
            long mealId = item.get("mealId").asLong();
            assertThat(ingredientsOfMeal(mealId))
                    .as(
                            "%s (%s)",
                            item.get("mealName").asString(),
                            item.get("mealSlot").asString())
                    .doesNotContainAnyElementsOf(excluded);
            String slot =
                    jdbc.queryForObject("SELECT meal_slot_code FROM veya.meal WHERE id = ?", String.class, mealId);
            if (slot != null) { // NULL = suitable for any slot (meal.meal_slot_code)
                assertThat(slot).isEqualTo(item.get("mealSlot").asString());
            }
        }
        assertThat(suggestion.get("totals").get("kcal").asDouble()).isBetween(1900 * 0.8, 1900 * 1.2);
    }

    @ParameterizedTest(name = "{0} minutes available -> {1}")
    @CsvSource({"10, 422", "15, 422", "25, 200"})
    @DisplayName(
            "US-03/US-09: with little time every suggested meal fits the time, otherwise TIME is reported as blocking")
    void suggestionsRespectTime(int minutes, int expectedStatus) {
        TestUser user = newUser("time");
        expect(200, "PUT", "/api/v1/me/profile", user.token(), ProfileApiTests.profile(1900, List.of()));
        expect(
                200,
                "PUT",
                "/api/v1/constraints/{date}",
                "/api/v1/constraints/2026-11-17",
                user.token(),
                Map.of(
                        "availableTimeMin",
                        minutes,
                        "availableEquipment",
                        List.of(),
                        "availableIngredients",
                        List.of(),
                        "excludedIngredients",
                        List.of()));

        Response response = call(
                "POST",
                "/api/v1/meal-plan-suggestions",
                user.token(),
                Map.of("date", "2026-11-17", "mealSlots", List.of("BREAKFAST", "LUNCH", "DINNER")));

        assertThat(response.status()).as(response.body()).isEqualTo(expectedStatus);
        if (expectedStatus == 422) {
            assertThat(response.json().get("code").asString()).isEqualTo("NO_FEASIBLE_MEAL_PLAN");
            assertThat(response.json().get("blockingConstraints").toString()).contains("TIME");
            return;
        }
        for (JsonNode item : response.json().get("items")) {
            assertThat(prepTime(item.get("mealId").asLong()))
                    .as(item.get("mealName").asString())
                    .isLessThanOrEqualTo(minutes);
        }
    }

    @ParameterizedTest(name = "unavailable [{0}], {1} min, equipment [{2}]")
    @CsvSource(
            delimiter = '|',
            value = {
                "FISH            | 40 | ''",
                "FISH;MILK       | 30 | ''",
                "FISH;GLUTEN;WHEAT | 45 | DUMBBELLS",
                "FISH;PEANUT;TREE_NUT | 60 | BICYCLE",
                "FISH;POTATO     | 20 | YOGA_MAT"
            })
    @DisplayName("US-16/US-18: UC-01 recovery with the V12 catalogue: the accepted plan meets every hard constraint")
    void recoveryRespectsHardConstraints(String unavailable, int minutes, String equipment) {
        planning.jdbc = jdbc;
        TestUser user = newUser("rec-cat");
        String date = "2026-11-16";
        expect(200, "PUT", "/api/v1/me/profile", user.token(), ProfileApiTests.profile(1900, List.of()));
        JsonNode plan = expect(
                        201,
                        "POST",
                        PlanningApiTests.PLANS,
                        user.token(),
                        Map.of(
                                "date",
                                date,
                                "items",
                                List.of(
                                        planning.meal("BREAKFAST", "08:00", "Oatmeal with banana"),
                                        planning.meal("LUNCH", "13:00", "Chicken rice bowl"),
                                        planning.meal("DINNER", "19:30", "Salmon with potatoes"),
                                        planning.workout("18:00", "Running, 10 km/h", 30))))
                .json();
        String planId = plan.get("planId").asString();
        Set<String> excluded = codes(unavailable);
        Set<String> available = codes(equipment);

        // UC-01: lunch +250 kcal confirmed, run skipped, ingredients/time/equipment of the day changed
        String lunch = itemKey(plan, "LUNCH");
        Map<String, Object> pizza = NutritionApiTests.manual(
                date,
                "LUNCH",
                "Office pizza",
                330,
                Math.round((plan.get("items").get(1).get("plannedKcal").asDouble() + 250) * 10) / 10.0);
        pizza.put("planItemKey", lunch);
        expect(201, "POST", "/api/v1/food-entries", user.token(), pizza);
        expect(
                200,
                "POST",
                PlanningApiTests.STATUS,
                path(PlanningApiTests.STATUS, planId, lunch),
                user.token(),
                Map.of("status", "COMPLETED"));
        Map<String, Object> skip = new HashMap<>();
        skip.put("date", date);
        skip.put("exerciseId", planning.exerciseId("Running, 10 km/h"));
        skip.put("planItemKey", itemKey(plan, "WORKOUT"));
        skip.put("status", "SKIPPED");
        skip.put("durationMin", null);
        expect(201, "POST", "/api/v1/activity-entries", user.token(), skip);
        expect(
                200,
                "PUT",
                "/api/v1/constraints/{date}",
                "/api/v1/constraints/" + date,
                user.token(),
                Map.of(
                        "availableTimeMin",
                        minutes,
                        "availableEquipment",
                        List.copyOf(available),
                        "availableIngredients",
                        List.of(),
                        "excludedIngredients",
                        List.copyOf(excluded)));

        // the no-solution case (US-19, 422) is covered by RecoveryApiTests; every row here has a feasible plan
        JsonNode proposal = expect(
                        201, "POST", PROPOSALS, path(PROPOSALS, planId, null), user.token(), Map.of("baseVersion", 1))
                .json();
        assertThat(proposal.get("changes").size()).isPositive();
        for (JsonNode change : proposal.get("changes")) {
            assertThat(change.get("reason").get("text").asString()).isNotBlank(); // US-17
        }
        JsonNode accepted = expect(
                        200,
                        "POST",
                        DECISION,
                        DECISION.replace(
                                "{proposalId}", proposal.get("proposalId").asString()),
                        user.token(),
                        Map.of("decision", "ACCEPT", "baseVersion", 1))
                .json();
        assertThat(accepted.get("decision").asString()).isEqualTo("ACCEPT");

        JsonNode after = expect(200, "GET", PlanningApiTests.PLAN, "/api/v1/plans/" + planId, user.token(), null)
                .json();
        assertThat(after.get("activeVersion").asInt()).isEqualTo(2);
        for (JsonNode item : after.get("items")) {
            if (!"PLANNED".equals(item.get("status").asString())) {
                continue; // completed / skipped items are frozen history (US-16)
            }
            if ("MEAL".equals(item.get("itemType").asString())) {
                long mealId = item.get("meal").get("mealId").asLong();
                assertThat(ingredientsOfMeal(mealId))
                        .as(item.get("meal").get("name").asString())
                        .doesNotContainAnyElementsOf(excluded);
                assertThat(prepTime(mealId)).isLessThanOrEqualTo(minutes);
            } else {
                assertThat(available)
                        .containsAll(equipmentOf(
                                item.get("exercise").get("exerciseId").asLong()));
                assertThat(item.get("durationMin").asInt()).isLessThanOrEqualTo(minutes);
            }
        }
    }
}
