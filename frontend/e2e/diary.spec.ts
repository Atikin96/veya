import { test, expect } from "@playwright/test";
import { PAST_DAY, call, catalogue, createAccount, saveProfile, signIn, type Plan } from "./support";

/**
 * D. Food diary and activity (US-05, US-06, US-07, US-13): entries are added, corrected and removed in the UI; the
 * stored entries, the plan-item links and the daily totals are checked against the API after every step.
 */

const date = PAST_DAY;

test("US-06/US-07: a manual entry linked to the planned meal is corrected and totals follow", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await saveProfile(request, account); // 1900 kcal target
  const c = await catalogue(request, account);
  const plan: Plan = await call(request, account, "POST", "/plans", 201, {
    date,
    items: [{ itemType: "MEAL", mealSlot: "BREAKFAST", plannedTime: "08:00", mealId: c.meal("Oatmeal with banana") }],
  });
  const breakfast = plan.items[0];
  await signIn(page, account);
  await page.goto(`/nutrition?date=${date}`);

  await page.getByRole("button", { name: "Manual entry" }).click();
  await page.getByLabel("Food or meal name").fill("Homemade porridge");
  await page.getByLabel("Calories per 100 g").fill("120");
  await page.getByLabel("Protein per 100 g").fill("4");
  await page.getByLabel("Fat per 100 g").fill("3");
  await page.getByLabel("Carbs per 100 g").fill("20");
  await page.getByLabel("Amount (g)").fill("250");
  await page.getByLabel("Meal", { exact: true }).selectOption("BREAKFAST");
  await page.getByLabel("Planned meal").selectOption(breakfast.itemKey);
  await expect(page.locator(".nt-draft")).toContainText("300 kcal");
  await page.getByRole("button", { name: "Add to diary" }).click();

  const entryRow = page.locator(".nt-entry").filter({ hasText: "Homemade porridge" });
  await expect(entryRow).toContainText("250 g · 300 kcal");
  await expect(entryRow).toContainText("linked to plan");
  await expect(page.locator(".nt-stat").filter({ hasText: "Eaten" })).toContainText("300 / 1,900 kcal");

  let entries = await call(request, account, "GET", `/food-entries?date=${date}`, 200);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    foodName: "Homemade porridge",
    portionG: 250,
    kcal: 300,
    proteinG: 10,
    mealSlot: "BREAKFAST",
    planItemKey: breakfast.itemKey,
  });

  // correction (US-06): portion 250 g -> 200 g recalculates the stored values
  await entryRow.getByRole("button", { name: "Correct Homemade porridge" }).click();
  await page.getByLabel("Portion of Homemade porridge, g").fill("200");
  await entryRow.getByRole("button", { name: "Save" }).click();
  await expect(entryRow).toContainText("200 g · 240 kcal");
  await expect(page.locator(".nt-stat").filter({ hasText: "Eaten" })).toContainText("240 / 1,900 kcal");

  entries = await call(request, account, "GET", `/food-entries?date=${date}`, 200);
  expect(entries[0]).toMatchObject({ portionG: 200, kcal: 240, planItemKey: breakfast.itemKey });
  const nutrition = await call(request, account, "GET", `/days/${date}/nutrition`, 200);
  expect(nutrition.consumed.kcal).toBe(240);
  expect(nutrition.remaining.kcal).toBe(1660);
});

test("US-05/US-06: a found food is logged and then removed; totals return to the previous value", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await saveProfile(request, account);
  await call(request, account, "POST", "/food-entries", 201, {
    date,
    mealSlot: "LUNCH",
    inputSource: "MANUAL",
    foodName: "Lunch kept",
    portionG: 100,
    kcal: 500,
    proteinG: 20,
    fatG: 20,
    carbsG: 50,
  });
  await signIn(page, account);
  await page.goto(`/nutrition?date=${date}`);
  await expect(page.locator(".nt-stat").filter({ hasText: "Eaten" })).toContainText("500 / 1,900 kcal");

  await page.getByLabel("Name or brand").fill("apple");
  const result = page.locator(".nt-result").filter({ hasText: /apple/i }).first();
  await expect(result).toBeVisible();
  const foodName = (await result.locator("strong").textContent())!;
  await result.click();
  await page.getByLabel("Amount (g)").fill("150");
  await page.getByLabel("Meal", { exact: true }).selectOption("SNACK");
  await page.getByRole("button", { name: "Add to diary" }).click();
  const added = page.locator(".nt-entry").filter({ hasText: foodName });
  await expect(added).toContainText("150 g");

  let entries = await call(request, account, "GET", `/food-entries?date=${date}`, 200);
  expect(entries).toHaveLength(2);
  const logged = entries.find((e: { foodName: string }) => e.foodName === foodName);
  expect(logged).toMatchObject({ mealSlot: "SNACK", portionG: 150, inputSource: "CATALOG" }); // local catalogue (provider disabled in tests)
  const withFood = await call(request, account, "GET", `/days/${date}/nutrition`, 200);
  expect(withFood.consumed.kcal).toBeCloseTo(500 + logged.kcal, 1);

  await added.getByRole("button", { name: `Remove ${foodName}` }).click();
  await expect(page.getByRole("status").filter({ hasText: `${foodName} was removed from your diary.` })).toBeVisible();
  await expect(page.locator(".nt-entry").filter({ hasText: foodName })).toHaveCount(0);
  await expect(page.locator(".nt-stat").filter({ hasText: "Eaten" })).toContainText("500 / 1,900 kcal");

  entries = await call(request, account, "GET", `/food-entries?date=${date}`, 200);
  expect(entries.map((e: { foodName: string }) => e.foodName)).toEqual(["Lunch kept"]);
});

test("US-13: logging the planned workout completes the plan item and counts its minutes", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await saveProfile(request, account);
  const c = await catalogue(request, account);
  const plan: Plan = await call(request, account, "POST", "/plans", 201, {
    date,
    items: [{ itemType: "WORKOUT", plannedTime: "18:00", exerciseId: c.exercise("Brisk walking"), durationMin: 30 }],
  });
  const planned = plan.items[0];
  await signIn(page, account);

  await page.goto(`/plan?date=${date}`);
  await page.getByRole("link", { name: "Log workout" }).click();
  await expect(page).toHaveURL(/\/workouts\?/);
  if (!(await page.getByRole("heading", { name: "Record an activity" }).isVisible())) {
    await page.getByRole("button", { name: "Add activity" }).click();
  }
  await expect(page.getByLabel("Planned workout")).toHaveValue(planned.itemKey);
  await page.getByLabel("Activity status").selectOption("COMPLETED");
  await page.getByLabel("Duration (minutes)").fill("25");
  await page.getByRole("button", { name: "Save activity" }).click();
  await expect(page.getByRole("status").last()).toBeVisible();

  const activities = await call(request, account, "GET", `/activity-entries?date=${date}`, 200);
  expect(activities).toHaveLength(1);
  expect(activities[0]).toMatchObject({ status: "COMPLETED", durationMin: 25, planItemKey: planned.itemKey });
  const stored: Plan = await call(request, account, "GET", `/plans/${plan.planId}`, 200);
  expect(stored.items[0].status).toBe("COMPLETED");
  const summary = await call(request, account, "GET", `/days/${date}/summary`, 200);
  expect(summary.activity).toEqual({ plannedWorkoutMin: 30, completedWorkoutMin: 25 });

  await page.goto(`/?date=${date}`);
  await expect(page.getByText("25 of 30 planned minutes done")).toBeVisible();
});
