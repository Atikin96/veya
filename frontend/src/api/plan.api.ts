
import { apiClient } from "./client";
import type { paths } from "../types/api/veya-api";
import { mockPlanApi } from "./mock/mock-plan.api";

type MealPlanSuggestionRequest =
  paths["/api/v1/meal-plan-suggestions"]["post"]["requestBody"]["content"]["application/json"];

type MealPlanSuggestionResponse =
  paths["/api/v1/meal-plan-suggestions"]["post"]["responses"][200]["content"]["application/json"];

type CreatePlanRequest =
  paths["/api/v1/plans"]["post"]["requestBody"]["content"]["application/json"];

type CreatePlanResponse =
  paths["/api/v1/plans"]["post"]["responses"][201]["content"]["application/json"];

const useMockApi = import.meta.env.VITE_USE_MOCK_API === "true";

export const planApi = {
  suggestMealPlan: async (
    data: MealPlanSuggestionRequest,
  ): Promise<MealPlanSuggestionResponse> => {
    if (useMockApi) {
      return mockPlanApi.suggestMealPlan(data);
    }

    const response = await apiClient.post(
      "/api/v1/meal-plan-suggestions",
      data,
    );

    return response.data;
  },

  createPlan: async (
    data: CreatePlanRequest,
  ): Promise<CreatePlanResponse> => {
    if (useMockApi) {
      return mockPlanApi.createPlan(data);
    }

    const response = await apiClient.post("/api/v1/plans", data);

    return response.data;
  },
};
