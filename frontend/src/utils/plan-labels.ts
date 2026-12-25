import type { Plan, PlanItem } from "../api/types";

/** Why the active plan version was created (plan_version.change_reason). */
export const CHANGE_REASONS: Record<Plan["changeReason"], string> = {
  INITIAL_PLAN: "initial plan",
  MEAL_REPLACEMENT: "meal replaced",
  EXERCISE_REPLACEMENT: "exercise replaced",
  RECOVERY_ACCEPTED: "recovery proposal accepted",
  RECOVERY_EDITED: "recovery proposal accepted with your edits",
};

export const STATUS_LABELS: Record<PlanItem["status"], string> = {
  PLANNED: "Planned",
  COMPLETED: "Completed",
  SKIPPED: "Skipped",
  MISSED: "Missed",
  CHANGED: "Changed",
};

/** Time used for ordering a meal that has no planned time; workouts without a time go last. */
const DEFAULT_MEAL_TIME: Record<string, string> = {
  BREAKFAST: "08:00",
  LUNCH: "13:00",
  SNACK: "16:00",
  DINNER: "19:00",
};

function sortTime(item: PlanItem): string {
  if (item.plannedTime) return item.plannedTime.slice(0, 5);
  return (item.mealSlot && DEFAULT_MEAL_TIME[item.mealSlot]) || "99:99";
}

/** Plan items in the order of the day: by planned time, meals without a time at their usual hour, workouts without a time last. */
export function byTime(a: PlanItem, b: PlanItem): number {
  return sortTime(a).localeCompare(sortTime(b));
}
