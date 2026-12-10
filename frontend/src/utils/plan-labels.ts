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

/** Plan items in time order; items without a time go last. */
export function byTime(a: PlanItem, b: PlanItem): number {
  return (a.plannedTime ?? "99:99").localeCompare(b.plannedTime ?? "99:99");
}
