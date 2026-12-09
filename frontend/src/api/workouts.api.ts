import { apiClient } from "./client";
import type { Body, Res } from "./types";

/** Exercise catalogue and activity records (US-12, US-13). */
export const workoutsApi = {
  getExercises: async (q?: string): Promise<Res<"/api/v1/exercises", "get", 200>> =>
    (await apiClient.get("/api/v1/exercises", { params: q ? { q } : {} })).data,

  getActivityEntries: async (date: string): Promise<Res<"/api/v1/activity-entries", "get", 200>> =>
    (await apiClient.get("/api/v1/activity-entries", { params: { date } })).data,

  createActivityEntry: async (
    data: Body<"/api/v1/activity-entries", "post">,
  ): Promise<Res<"/api/v1/activity-entries", "post", 201>> =>
    (await apiClient.post("/api/v1/activity-entries", data)).data,
};
