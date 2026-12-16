import { apiClient } from "./client";
import type { Body, MealSlot, Res } from "./types";

/** Food catalogue, diary, totals and saved meals (US-05 to US-08). */
export const nutritionApi = {
  /** Local catalogue; with `external` also the food provider (only on an explicit user action - US-05). */
  searchFoods: async (q: string, limit = 10, external = false): Promise<Res<"/api/v1/foods", "get", 200>> =>
    (await apiClient.get("/api/v1/foods", { params: external ? { q, limit, external: true } : { q, limit } }))
      .data,

  listMeals: async (
    params: { mealSlot?: MealSlot; q?: string } = {},
  ): Promise<Res<"/api/v1/meals", "get", 200>> =>
    (await apiClient.get("/api/v1/meals", { params })).data,

  getFoodEntries: async (date: string): Promise<Res<"/api/v1/food-entries", "get", 200>> =>
    (await apiClient.get("/api/v1/food-entries", { params: { date } })).data,

  createFoodEntry: async (
    data: Body<"/api/v1/food-entries", "post">,
  ): Promise<Res<"/api/v1/food-entries", "post", 201>> =>
    (await apiClient.post("/api/v1/food-entries", data)).data,

  updateFoodEntry: async (
    entryId: string,
    data: Body<"/api/v1/food-entries/{entryId}", "patch">,
  ): Promise<Res<"/api/v1/food-entries/{entryId}", "patch", 200>> =>
    (await apiClient.patch(`/api/v1/food-entries/${entryId}`, data)).data,

  deleteFoodEntry: async (entryId: string): Promise<void> => {
    await apiClient.delete(`/api/v1/food-entries/${entryId}`);
  },

  getRecentFoods: async (limit = 8): Promise<Res<"/api/v1/food-entries/recent", "get", 200>> =>
    (await apiClient.get("/api/v1/food-entries/recent", { params: { limit } })).data,

  getNutritionSummary: async (date: string): Promise<Res<"/api/v1/days/{date}/nutrition", "get", 200>> =>
    (await apiClient.get(`/api/v1/days/${date}/nutrition`)).data,

  getSavedMeals: async (): Promise<Res<"/api/v1/saved-meals", "get", 200>> =>
    (await apiClient.get("/api/v1/saved-meals")).data,

  createSavedMeal: async (
    data: Body<"/api/v1/saved-meals", "post">,
  ): Promise<Res<"/api/v1/saved-meals", "post", 201>> =>
    (await apiClient.post("/api/v1/saved-meals", data)).data,

  logSavedMeal: async (
    savedMealId: string,
    data: Body<"/api/v1/saved-meals/{savedMealId}/entries", "post">,
  ): Promise<Res<"/api/v1/saved-meals/{savedMealId}/entries", "post", 201>> =>
    (await apiClient.post(`/api/v1/saved-meals/${savedMealId}/entries`, data)).data,
};
