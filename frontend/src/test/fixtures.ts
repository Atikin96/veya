import type { Plan, PlanItem } from "../api/types";

export const PLAN_ID = "11111111-1111-4111-8111-111111111111";
export const DINNER_KEY = "22222222-2222-4222-8222-222222222222";
export const WORKOUT_KEY = "33333333-3333-4333-8333-333333333333";

export function mealItem(overrides: Partial<PlanItem> = {}): PlanItem {
  return {
    itemKey: DINNER_KEY,
    status: "PLANNED",
    itemType: "MEAL",
    mealSlot: "DINNER",
    plannedTime: "19:00",
    meal: { mealId: 10, name: "Pork with potatoes" },
    exercise: null,
    plannedKcal: 580,
    plannedProteinG: 40,
    plannedFatG: 20,
    plannedCarbsG: 60,
    durationMin: null,
    ...overrides,
  };
}

export function workoutItem(overrides: Partial<PlanItem> = {}): PlanItem {
  return {
    itemKey: WORKOUT_KEY,
    status: "PLANNED",
    itemType: "WORKOUT",
    mealSlot: null,
    plannedTime: "18:00",
    meal: null,
    exercise: { exerciseId: 2, name: "Brisk walking" },
    plannedKcal: null,
    plannedProteinG: null,
    plannedFatG: null,
    plannedCarbsG: null,
    durationMin: 30,
    ...overrides,
  };
}

export function plan(overrides: Partial<Plan> = {}): Plan {
  return {
    planId: PLAN_ID,
    date: "2026-12-09",
    activeVersion: 1,
    changeReason: "INITIAL_PLAN",
    versionCreatedAt: "2026-12-09T08:00:00Z",
    recoveryRequired: false,
    items: [workoutItem(), mealItem()],
    ...overrides,
  };
}
