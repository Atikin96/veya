
import type { components } from "../../types/api/veya-api";

type MealSlot = components["schemas"]["MealSlot"];

export interface MockMeal {
  mealId: number;
  name: string;
  mealSlot: MealSlot;
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
}

export const mockMeals: MockMeal[] = [
  {
    mealId: 101,
    name: "Oatmeal with banana",
    mealSlot: "BREAKFAST",
    kcal: 350,
    proteinG: 11,
    fatG: 7,
    carbsG: 62,
  },
  {
    mealId: 102,
    name: "Greek yogurt bowl",
    mealSlot: "BREAKFAST",
    kcal: 280,
    proteinG: 20,
    fatG: 7,
    carbsG: 32,
  },
  {
    mealId: 103,
    name: "Chicken rice bowl",
    mealSlot: "LUNCH",
    kcal: 520,
    proteinG: 42,
    fatG: 10,
    carbsG: 65,
  },
  {
    mealId: 104,
    name: "Salmon with rice",
    mealSlot: "LUNCH",
    kcal: 610,
    proteinG: 38,
    fatG: 22,
    carbsG: 65,
  },
  {
    mealId: 105,
    name: "Fresh fruit",
    mealSlot: "SNACK",
    kcal: 150,
    proteinG: 2,
    fatG: 0.5,
    carbsG: 35,
  },
  {
    mealId: 107,
    name: "Greek yogurt & berries",
    mealSlot: "SNACK",
    kcal: 110,
    proteinG: 12,
    fatG: 2,
    carbsG: 12,
  },
  {
    mealId: 106,
    name: "Light chicken pasta",
    mealSlot: "DINNER",
    kcal: 550,
    proteinG: 38,
    fatG: 14,
    carbsG: 55,
  },
  {
    mealId: 108,
    name: "Salmon with vegetables",
    mealSlot: "DINNER",
    kcal: 480,
    proteinG: 36,
    fatG: 20,
    carbsG: 32,
  },
];

export function getMockMealsForSlot(slot: MealSlot): MockMeal[] {
  return mockMeals.filter((meal) => meal.mealSlot === slot);
}

export function getMockMealById(mealId: number): MockMeal | undefined {
  return mockMeals.find((meal) => meal.mealId === mealId);
}
