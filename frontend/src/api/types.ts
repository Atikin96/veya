/** Short names for the generated contract types (docs/api/openapi.yaml → src/types/api/veya-api.d.ts). */
import type { components, paths } from "../types/api/veya-api";

type S = components["schemas"];

type JsonOf<T> = T extends { content: { "application/json": infer B } } ? B : never;

/** JSON body of a documented response, e.g. Res<"/api/v1/me", "get", 200>; follows the contract when regenerated. */
export type Res<
  P extends keyof paths,
  M extends keyof paths[P],
  C extends number,
> = paths[P][M] extends { responses: infer R }
  ? C extends keyof R
    ? JsonOf<R[C]>
    : never
  : never;

/** JSON request body of an operation. */
export type Body<P extends keyof paths, M extends keyof paths[P]> = paths[P][M] extends {
  requestBody?: infer B;
}
  ? JsonOf<NonNullable<B>>
  : never;

export type Account = S["Account"];
export type ConsentDocument = S["ConsentDocument"];
export type UserConsent = S["UserConsent"];
export type DataExport = S["DataExport"];
export type ReferenceData = S["ReferenceData"];
export type CodeName = S["CodeName"];
export type Goal = S["Goal"];
export type Profile = S["Profile"];
export type ProfileRequest = S["ProfileRequest"];
export type DailyConstraints = S["DailyConstraints"];
export type DailyConstraintsRequest = S["DailyConstraintsRequest"];
export type DailyConstraintsResult = S["DailyConstraintsResult"];
export type FoodItem = S["FoodItem"];
export type FoodSearchResult = S["FoodSearchResult"];
export type MealCandidate = S["MealCandidate"];
export type FoodEntry = S["FoodEntry"];
export type FoodEntryRequest = S["FoodEntryRequest"];
export type FoodEntryPatch = S["FoodEntryPatch"];
export type FoodEntryResult = S["FoodEntryResult"];
export type SavedMeal = S["SavedMeal"];
export type SavedMealRequest = S["SavedMealRequest"];
export type NutritionSummary = S["NutritionSummary"];
export type MealSlot = S["MealSlot"];
export type Macros = S["Macros"];
export type Plan = S["Plan"];
export type PlanItem = S["PlanItem"];
export type PlanItemInput = S["PlanItemInput"];
export type CreatePlanRequest = S["CreatePlanRequest"];
export type MealPlanSuggestion = S["MealPlanSuggestion"];
export type MealOptions = S["MealOptions"];
export type ExerciseOptions = S["ExerciseOptions"];
export type ReplacementRequest = S["ReplacementRequest"];
export type ItemStatusResult = S["ItemStatusResult"];
export type Deviation = S["Deviation"];
export type Exercise = S["Exercise"];
export type ActivityEntry = S["ActivityEntry"];
export type ActivityEntryRequest = S["ActivityEntryRequest"];
export type ActivityEntryResult = S["ActivityEntryResult"];
export type RecoveryProposal = S["RecoveryProposal"];
export type RecoveryChange = S["RecoveryChange"];
export type DecisionRequest = S["DecisionRequest"];
export type DecisionResult = S["DecisionResult"];
export type DaySummary = S["DaySummary"];
export type Reason = S["Reason"];

export const MEAL_SLOTS: MealSlot[] = ["BREAKFAST", "LUNCH", "SNACK", "DINNER"];

export const SLOT_LABELS: Record<MealSlot, string> = {
  BREAKFAST: "Breakfast",
  LUNCH: "Lunch",
  SNACK: "Snack",
  DINNER: "Dinner",
};
