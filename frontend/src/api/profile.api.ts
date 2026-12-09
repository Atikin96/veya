import { apiClient } from "./client";
import type { Body, Res } from "./types";

/** Profile, goal and daily constraints (US-02, US-03) and the reference vocabularies of the forms. */
export const profileApi = {
  getReferenceData: async (): Promise<Res<"/api/v1/reference-data", "get", 200>> =>
    (await apiClient.get("/api/v1/reference-data")).data,

  /** Rejects with ApiError PROFILE_NOT_FOUND (404) before the first save. */
  getProfile: async (): Promise<Res<"/api/v1/me/profile", "get", 200>> =>
    (await apiClient.get("/api/v1/me/profile")).data,

  saveProfile: async (
    data: Body<"/api/v1/me/profile", "put">,
  ): Promise<Res<"/api/v1/me/profile", "put", 200>> =>
    (await apiClient.put("/api/v1/me/profile", data)).data,

  getConstraints: async (date: string): Promise<Res<"/api/v1/constraints/{date}", "get", 200>> =>
    (await apiClient.get(`/api/v1/constraints/${date}`)).data,

  saveConstraints: async (
    date: string,
    data: Body<"/api/v1/constraints/{date}", "put">,
  ): Promise<Res<"/api/v1/constraints/{date}", "put", 200>> =>
    (await apiClient.put(`/api/v1/constraints/${date}`, data)).data,
};
