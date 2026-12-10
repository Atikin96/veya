import { test, expect } from "@playwright/test";
import { call, createAccount, signIn, today } from "./support";

/**
 * UC-01 end to end against the real API: lunch +250 kcal, the run skipped, 40 minutes left and fish unavailable ->
 * the user reviews the proposal and EDITs it (smaller dinner, added workout not added) -> version 2, RECOVERY_EDITED.
 */
test("the user edits a recovery proposal and the plan gets a new version", async ({ page, request }) => {
  const account = await createAccount(request);
  const date = today();
  await call(request, account, "PUT", "/me/profile", 200, {
    goal: "MAINTAIN_WEIGHT",
    energyTargetKcal: 1900,
    proteinTargetG: 100,
    fatTargetG: 65,
    carbsTargetG: 230,
    foodExclusions: [],
  });
  const meals: { mealId: number; name: string }[] = await call(request, account, "GET", "/meals?limit=100", 200);
  const exercises: { exerciseId: number; name: string }[] = await call(request, account, "GET", "/exercises", 200);
  const mealId = (name: string) => meals.find((m) => m.name === name)!.mealId;
  const run = exercises.find((e) => e.name === "Running, 10 km/h")!.exerciseId;
  const plan = await call(request, account, "POST", "/plans", 201, {
    date,
    items: [
      { itemType: "MEAL", mealSlot: "BREAKFAST", plannedTime: "08:00", mealId: mealId("Oatmeal with banana") },
      { itemType: "MEAL", mealSlot: "LUNCH", plannedTime: "13:00", mealId: mealId("Chicken rice bowl") },
      { itemType: "MEAL", mealSlot: "DINNER", plannedTime: "19:30", mealId: mealId("Salmon with potatoes") },
      { itemType: "WORKOUT", plannedTime: "18:00", exerciseId: run, durationMin: 30 },
    ],
  });
  type Item = { itemKey: string; itemType: string; mealSlot: string | null; plannedKcal: number | null };
  const lunch = plan.items.find((i: Item) => i.mealSlot === "LUNCH");
  const workout = plan.items.find((i: Item) => i.itemType === "WORKOUT");
  await call(request, account, "POST", "/food-entries", 201, {
    date,
    mealSlot: "LUNCH",
    inputSource: "MANUAL",
    foodName: "Office pizza",
    portionG: 300,
    kcal: Math.round((lunch.plannedKcal + 250) * 10) / 10,
    proteinG: 32,
    fatG: 38,
    carbsG: 110,
    planItemKey: lunch.itemKey,
  });
  await call(request, account, "POST", `/plans/${plan.planId}/items/${lunch.itemKey}/status`, 200, {
    status: "COMPLETED",
  });
  await call(request, account, "POST", "/activity-entries", 201, {
    date,
    exerciseId: run,
    status: "SKIPPED",
    durationMin: null,
    planItemKey: workout.itemKey,
  });
  await call(request, account, "PUT", `/constraints/${date}`, 200, {
    availableTimeMin: 40,
    availableEquipment: [],
    availableIngredients: [],
    excludedIngredients: ["FISH"],
  });

  await signIn(page, account);
  await expect(page.getByRole("heading", { name: "Your daily plan needs an adjustment." })).toBeVisible();
  await page.getByRole("link", { name: "Review the rest of the day" }).click();

  await expect(page.getByRole("heading", { name: "Bring your plan back into rhythm" })).toBeVisible();
  const dinner = page.locator(".pr-item").filter({ hasText: "Replace dinner" });
  const added = page.locator(".pr-item").filter({ hasText: "Add workout" });
  await expect(dinner).toContainText("Salmon with potatoes");

  await page.getByRole("button", { name: "Edit changes" }).click();
  await dinner.getByLabel("Portion, %").fill("75");
  await dinner.getByLabel("Time").fill("19:00");
  await added.getByLabel("Do not add").check();
  await page.getByRole("button", { name: "Save edited plan" }).click();

  await expect(page).toHaveURL(new RegExp(`/plan\\?date=${date}`));
  await expect(page.getByText(/Version 2 · recovery proposal accepted with your edits/)).toBeVisible();
  await expect(page.getByText("Salmon with potatoes")).toHaveCount(0);
});
