
import type { components } from "../../types/api/veya-api";
import {
  readMockDatabase,
  updateMockDatabase,
  createMockId,
} from "./mock-storage";

type Exercise = components["schemas"]["Exercise"];
type ActivityEntry = components["schemas"]["ActivityEntry"];
type ActivityEntryRequest = components["schemas"]["ActivityEntryRequest"];
type ActivityEntryResult = components["schemas"]["ActivityEntryResult"];

const exercises: Exercise[] = [
  {
    exerciseId: 1,
    name: "Dumbbell squats",
    metValue: 5,
    requiredEquipment: ["DUMBBELLS"],
  },
  {
    exerciseId: 2,
    name: "Glute bridge",
    metValue: 3.5,
    requiredEquipment: ["MAT"],
  },
  {
    exerciseId: 3,
    name: "Brisk walking",
    metValue: 4.3,
    requiredEquipment: [],
  },
  {
    exerciseId: 4,
    name: "Joint warm-up",
    metValue: 2.5,
    requiredEquipment: [],
  },
  {
    exerciseId: 5,
    name: "Bent-over dumbbell rows",
    metValue: 5,
    requiredEquipment: ["DUMBBELLS"],
  },
  {
    exerciseId: 6,
    name: "Stretching",
    metValue: 2.3,
    requiredEquipment: ["MAT"],
  },
];

export const mockWorkoutsApi = {
  getExercises: async (): Promise<Exercise[]> => {
    return exercises;
  },

  getActivityEntries: async (
    date: string,
  ): Promise<ActivityEntry[]> => {
    const database = readMockDatabase();

    return database.activityEntries.filter(
      (entry) => entry.date === date,
    );
  },

  createActivityEntry: async (
    data: ActivityEntryRequest,
  ): Promise<ActivityEntryResult> => {
    const exercise = exercises.find(
      (item) => item.exerciseId === data.exerciseId,
    );

    if (!exercise) {
      throw new Error("Exercise not found.");
    }

    if (
      data.status !== "SKIPPED" &&
      (!data.durationMin || data.durationMin <= 0)
    ) {
      throw new Error("A valid activity duration is required.");
    }

    const entry: ActivityEntry = {
      entryId: createMockId(),
      date: data.date,
      exerciseId: data.exerciseId,
      exerciseName: exercise.name,
      planItemKey: data.planItemKey ?? null,
      status: data.status,
      durationMin:
        data.status === "SKIPPED" ? null : data.durationMin ?? null,
      createdAt: new Date().toISOString(),
    };

    updateMockDatabase((database) => ({
      ...database,
      activityEntries: [
        ...database.activityEntries,
        entry,
      ],
    }));

    return {
      entry,
      recoveryRequired: null,
    };
  },
};
