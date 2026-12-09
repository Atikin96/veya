import { apiClient } from "./client";
import type { Body, Res } from "./types";

/** Daily plans, versions, replacements and item status (US-09, US-10, US-12 to US-15, US-20). */
export const planApi = {
  suggestMealPlan: async (
    data: Body<"/api/v1/meal-plan-suggestions", "post">,
  ): Promise<Res<"/api/v1/meal-plan-suggestions", "post", 200>> =>
    (await apiClient.post("/api/v1/meal-plan-suggestions", data)).data,

  createPlan: async (
    data: Body<"/api/v1/plans", "post">,
  ): Promise<Res<"/api/v1/plans", "post", 201>> =>
    (await apiClient.post("/api/v1/plans", data)).data,

  /** Active plan of a date; rejects with ApiError PLAN_NOT_FOUND (404) when the day has no plan. */
  getPlanByDate: async (date: string): Promise<Res<"/api/v1/plans", "get", 200>> =>
    (await apiClient.get("/api/v1/plans", { params: { date } })).data,

  getPlan: async (planId: string): Promise<Res<"/api/v1/plans/{planId}", "get", 200>> =>
    (await apiClient.get(`/api/v1/plans/${planId}`)).data,

  getMealOptions: async (
    planId: string,
    itemKey: string,
  ): Promise<Res<"/api/v1/meal-options", "post", 200>> =>
    (await apiClient.post("/api/v1/meal-options", { planId, itemKey })).data,

  getExerciseOptions: async (
    planId: string,
    itemKey: string,
  ): Promise<Res<"/api/v1/exercise-options", "post", 200>> =>
    (await apiClient.post("/api/v1/exercise-options", { planId, itemKey })).data,

  replaceItem: async (
    planId: string,
    itemKey: string,
    data: Body<"/api/v1/plans/{planId}/items/{itemKey}/replacement", "post">,
  ): Promise<Res<"/api/v1/plans/{planId}/items/{itemKey}/replacement", "post", 200>> =>
    (await apiClient.post(`/api/v1/plans/${planId}/items/${itemKey}/replacement`, data)).data,

  recordStatus: async (
    planId: string,
    itemKey: string,
    data: Body<"/api/v1/plans/{planId}/items/{itemKey}/status", "post">,
  ): Promise<Res<"/api/v1/plans/{planId}/items/{itemKey}/status", "post", 200>> =>
    (await apiClient.post(`/api/v1/plans/${planId}/items/${itemKey}/status`, data)).data,

  getOpenDeviations: async (
    planId: string,
  ): Promise<Res<"/api/v1/plans/{planId}/deviations", "get", 200>> =>
    (await apiClient.get(`/api/v1/plans/${planId}/deviations`)).data,

  getDaySummary: async (date: string): Promise<Res<"/api/v1/days/{date}/summary", "get", 200>> =>
    (await apiClient.get(`/api/v1/days/${date}/summary`)).data,
};
