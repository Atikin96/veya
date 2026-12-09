import type { components } from "../../types/api/veya-api";
import {
  readMockDatabase,
  updateMockDatabase,
  createMockId,
} from "./mock-storage";

type FoodItem = components["schemas"]["FoodItem"];
type FoodEntry = components["schemas"]["FoodEntry"];
type FoodEntryRequest = components["schemas"]["FoodEntryRequest"];
type FoodSearchResult = components["schemas"]["FoodSearchResult"];
type NutritionSummary = components["schemas"]["NutritionSummary"];

export const mockNutritionApi = {
async searchFoods(params: {
  q?: string;
  limit?: number;
}): Promise<FoodSearchResult> {
  const database = readMockDatabase();
  const query = params.q?.trim().toLowerCase() ?? "";

  const items = database.foods
    .filter((food: FoodItem) =>
      food.name.toLowerCase().includes(query),
    )
    .slice(0, params.limit ?? 20);

  return {
    providerStatus: "OK",
    items,
  };
},
  async getFoodEntries(date: string): Promise<FoodEntry[]> {
    return readMockDatabase().foodEntries.filter(
      (entry) => entry.date === date,
    );
  },

    async createFoodEntry(
    data: FoodEntryRequest,
  ): Promise<{
    entry: FoodEntry;
    recoveryRequired: boolean | null;
  }> {
    const now = new Date().toISOString();

    const entry: FoodEntry = {
      entryId: createMockId(),
      date: data.date,
      mealSlot: data.mealSlot,
      inputSource: data.inputSource,
      foodId: data.foodId ?? null,
      savedMealId: null,
      planItemKey: data.planItemKey ?? null,
      foodName: data.foodName,
      portionG: data.portionG,
      kcal: data.kcal,
      proteinG: data.proteinG,
      fatG: data.fatG,
      carbsG: data.carbsG,
      createdAt: now,
      updatedAt: now,
    };

    let recoveryRequired = false;

    updateMockDatabase((database) => {
      const updatedEntries = [...database.foodEntries, entry];

      const isSamePlanDate = database.plan.date === data.date;

      const matchedPlanItem = database.plan.items.find(
        (item) =>
          isSamePlanDate &&
          item.itemKey === data.planItemKey &&
          item.status === "PLANNED",
      );

      const updatedPlanItems = database.plan.items.map((item) =>
        matchedPlanItem && item.itemKey === matchedPlanItem.itemKey
          ? { ...item, status: "COMPLETED" as const }
          : item,
      );

      const consumedKcal = updatedEntries
        .filter((item) => item.date === data.date)
        .reduce((sum, item) => sum + item.kcal, 0);

      const plannedRemaining = updatedPlanItems
        .filter(
          (item) =>
            item.status === "PLANNED" &&
            item.itemType === "MEAL" &&
            item.plannedKcal !== null,
        )
        .reduce((sum, item) => sum + (item.plannedKcal ?? 0), 0);

      const targetKcal = 2000;
      const forecastKcal = consumedKcal + plannedRemaining;

      const exceedsPlannedKcal =
        matchedPlanItem?.plannedKcal !== null &&
        matchedPlanItem?.plannedKcal !== undefined &&
        data.kcal > matchedPlanItem.plannedKcal;

      recoveryRequired =
        exceedsPlannedKcal || forecastKcal > targetKcal;

      return {
        ...database,
        foodEntries: updatedEntries,
        plan: {
          ...database.plan,
          items: updatedPlanItems,
          recoveryRequired,
        },
      };
    });

    return {
      entry,
      recoveryRequired,
    };
  },

  async getNutritionSummary(date: string): Promise<NutritionSummary> {
    const database = readMockDatabase();

    const entries = database.foodEntries.filter(
      (entry) => entry.date === date,
    );

    const consumed = entries.reduce(
      (total, entry) => ({
        kcal: total.kcal + entry.kcal,
        proteinG: total.proteinG + entry.proteinG,
        fatG: total.fatG + entry.fatG,
        carbsG: total.carbsG + entry.carbsG,
      }),
      {
        kcal: 0,
        proteinG: 0,
        fatG: 0,
        carbsG: 0,
      },
    );

    const target = {
      kcal: 2000,
      proteinG: 120,
      fatG: 65,
      carbsG: 230,
    };

    return {
      date,
      consumed,
      target,
      remaining: {
        kcal: target.kcal - consumed.kcal,
        proteinG: target.proteinG - consumed.proteinG,
        fatG: target.fatG - consumed.fatG,
        carbsG: target.carbsG - consumed.carbsG,
      },
      entryCount: entries.length,
    };
  },
};