
import type { components } from "../../types/api/veya-api";
import {
  readMockDatabase,
  updateMockDatabase,
  createMockId,
} from "./mock-storage";
import { getMockMealById, getMockMealsForSlot } from "./mock-meals";

type Plan = components["schemas"]["Plan"];
type PlanItem = components["schemas"]["PlanItem"];
type MealSlot = components["schemas"]["MealSlot"];
type MealPlanSuggestionRequest =
  components["schemas"]["MealPlanSuggestionRequest"];
type MealPlanSuggestion =
  components["schemas"]["MealPlanSuggestion"];
type CreatePlanRequest = components["schemas"]["CreatePlanRequest"];

const target = {
  kcal: 2000,
  proteinG: 120,
  fatG: 65,
  carbsG: 230,
};

const mealTimes: Record<MealSlot, string> = {
  BREAKFAST: "08:00",
  LUNCH: "13:00",
  SNACK: "16:00",
  DINNER: "19:00",
};

export const mockPlanApi = {
  async suggestMealPlan(
    data: MealPlanSuggestionRequest,
  ): Promise<MealPlanSuggestion> {
    const slots = data.mealSlots ?? [
      "BREAKFAST",
      "LUNCH",
      "SNACK",
      "DINNER",
    ];

    const items = slots.map((slot) => {
      const meal = getMockMealsForSlot(slot)[0];

      if (!meal) {
        throw new Error(`No meals available for ${slot}.`);
      }

      return {
        itemType: "MEAL" as const,
        mealSlot: slot,
        plannedTime: mealTimes[slot],
        mealId: meal.mealId,
        mealName: meal.name,
        kcal: meal.kcal,
        proteinG: meal.proteinG,
        fatG: meal.fatG,
        carbsG: meal.carbsG,
      };
    });

    const totals = items.reduce(
      (sum, item) => ({
        kcal: sum.kcal + item.kcal,
        proteinG: sum.proteinG + item.proteinG,
        fatG: sum.fatG + item.fatG,
        carbsG: sum.carbsG + item.carbsG,
      }),
      { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 },
    );

    return {
      date: data.date,
      items,
      totals,
      target,
    };
  },

  async createPlan(data: CreatePlanRequest): Promise<Plan> {
    const database = readMockDatabase();

    if (database.plan.items.length > 0) {
      throw new Error("A plan has already been created.");
    }

    const items: PlanItem[] = data.items.map((input) => {
      if (input.itemType !== "MEAL" || input.mealId === undefined) {
        throw new Error(
          "Mock plan creation currently supports meal items only.",
        );
      }

      const meal = getMockMealById(input.mealId);

      if (!meal) {
        throw new Error(`Meal ${input.mealId} was not found.`);
      }

      if (input.mealSlot !== meal.mealSlot) {
        throw new Error("The selected meal does not match its meal slot.");
      }

      const loggedEntries = database.foodEntries.filter(
        (entry) =>
          entry.date === data.date &&
          entry.mealSlot === meal.mealSlot,
      );

      const alreadyLogged = loggedEntries.length > 0;

      const actualMealName = loggedEntries
        .map((entry) => entry.foodName)
        .join(" + ");

      const actualMacros = loggedEntries.reduce(
        (sum, entry) => ({
          kcal: sum.kcal + entry.kcal,
          proteinG: sum.proteinG + entry.proteinG,
          fatG: sum.fatG + entry.fatG,
          carbsG: sum.carbsG + entry.carbsG,
        }),
        { kcal: 0, proteinG: 0, fatG: 0, carbsG: 0 },
      );

      return {
        itemKey: createMockId(),
        status: alreadyLogged ? "COMPLETED" : "PLANNED",
        itemType: "MEAL",
        mealSlot: meal.mealSlot,
        plannedTime: input.plannedTime ?? mealTimes[meal.mealSlot],
        meal: {
          mealId: loggedEntries[0]?.foodId ?? meal.mealId,
          name: alreadyLogged ? actualMealName : meal.name,
        },
        exercise: null,
        plannedKcal: alreadyLogged ? actualMacros.kcal : meal.kcal,
        plannedProteinG: alreadyLogged
          ? actualMacros.proteinG
          : meal.proteinG,
        plannedFatG: alreadyLogged ? actualMacros.fatG : meal.fatG,
        plannedCarbsG: alreadyLogged ? actualMacros.carbsG : meal.carbsG,
        durationMin: null,
      };
    });

    if (items.length === 0) {
      throw new Error("Add at least one meal to create a plan.");
    }

    const plan: Plan = {
      planId: createMockId(),
      date: data.date,
      activeVersion: 1,
      changeReason: "INITIAL_PLAN",
      versionCreatedAt: new Date().toISOString(),
      recoveryRequired: false,
      items,
    };

    updateMockDatabase((current) => ({
      ...current,
      plan,
    }));

    return plan;
  },
};
