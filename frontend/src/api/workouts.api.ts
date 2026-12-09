
import { apiClient } from "./client";
import type { paths } from "../types/api/veya-api";
import { mockWorkoutsApi } from "./mock/mock-workouts.api";

type ExerciseSearchParams =
  paths["/api/v1/exercises"]["get"]["parameters"]["query"];

type ExercisesResponse =
  paths["/api/v1/exercises"]["get"]["responses"][200]["content"]["application/json"];

type ActivityEntriesResponse =
  paths["/api/v1/activity-entries"]["get"]["responses"][200]["content"]["application/json"];

type CreateActivityEntryRequest =
  paths["/api/v1/activity-entries"]["post"]["requestBody"]["content"]["application/json"];

type CreateActivityEntryResponse =
  paths["/api/v1/activity-entries"]["post"]["responses"][201]["content"]["application/json"];

const useMockApi = import.meta.env.VITE_USE_MOCK_API === "true";

export const workoutsApi = {
  getExercises: async (
    params?: ExerciseSearchParams,
  ): Promise<ExercisesResponse> => {
    if (useMockApi) {
      const exercises = await mockWorkoutsApi.getExercises();
      const query = params?.q?.toLowerCase().trim();

      return query
        ? exercises.filter((exercise) =>
            exercise.name.toLowerCase().includes(query),
          )
        : exercises;
    }

    const response = await apiClient.get("/api/v1/exercises", {
      params,
    });

    return response.data;
  },

  getActivityEntries: async (
    date: string,
  ): Promise<ActivityEntriesResponse> => {
    if (useMockApi) {
      return mockWorkoutsApi.getActivityEntries(date);
    }

    const response = await apiClient.get("/api/v1/activity-entries", {
      params: { date },
    });

    return response.data;
  },

  createActivityEntry: async (
    data: CreateActivityEntryRequest,
  ): Promise<CreateActivityEntryResponse> => {
    if (useMockApi) {
      return mockWorkoutsApi.createActivityEntry(data);
    }

    const response = await apiClient.post(
      "/api/v1/activity-entries",
      data,
    );

    return response.data;
  },
};
