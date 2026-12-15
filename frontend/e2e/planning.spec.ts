import { test, expect, type Page } from "@playwright/test";
import { PAST_DAY, call, createAccount, saveProfile, signIn, type Plan, type TestAccount } from "./support";

/**
 * C. Planning (US-09, US-10, US-12, US-13, US-14): suggestions -> plan -> retrieval -> meal and exercise replacement
 * (each a new version) -> item statuses, verified in the UI and against the stored plan.
 */

const date = PAST_DAY;

function row(page: Page, text: string) {
  return page.locator(".pd-item").filter({ hasText: text });
}

async function storedPlan(request: Parameters<typeof call>[0], account: TestAccount): Promise<Plan> {
  return call(request, account, "GET", `/plans?date=${date}`, 200);
}

test("US-09/US-12: the suggested menu and a chosen workout become plan version 1", async ({ page, request }) => {
  const account = await createAccount(request);
  await saveProfile(request, account);
  const suggestion = await call(request, account, "POST", "/meal-plan-suggestions", 200, {
    date,
    mealSlots: ["BREAKFAST", "LUNCH", "DINNER"],
  });
  const suggested = new Map<string, number>(
    suggestion.items.map((i: { mealSlot: string; mealId: number }) => [i.mealSlot, i.mealId]),
  );
  await signIn(page, account);

  await page.goto(`/plan/create?date=${date}`);
  // the UI preselects exactly the server's deterministic suggestion (US-09)
  for (const [mealSlot, label] of [
    ["BREAKFAST", "breakfast"],
    ["LUNCH", "lunch"],
    ["DINNER", "dinner"],
  ]) {
    await expect(page.getByLabel(`Choose a meal for ${label}`)).toHaveValue(String(suggested.get(mealSlot)));
  }

  await page.getByRole("button", { name: "Add workout" }).click();
  const workoutCard = page.locator(".pc-workout-fields").first();
  await workoutCard.getByLabel("Exercise").selectOption({ label: "Brisk walking" });
  await workoutCard.getByLabel("Duration, min").fill("30");
  await workoutCard.getByLabel("Time").fill("18:00");
  await page.getByRole("button", { name: "Save my plan" }).click();

  await expect(page).toHaveURL(new RegExp(`/plan\\?date=${date}`));
  await expect(page.getByText(/Version 1 · initial plan/)).toBeVisible();
  await expect(row(page, "Brisk walking")).toContainText("30 min");

  const plan = await storedPlan(request, account);
  expect(plan.activeVersion).toBe(1);
  expect(plan.changeReason).toBe("INITIAL_PLAN");
  expect(plan.items.filter((i) => i.itemType === "MEAL").map((i) => [i.mealSlot, i.meal!.mealId])).toEqual(
    expect.arrayContaining([...suggested.entries()]),
  );
  const walk = plan.items.find((i) => i.itemType === "WORKOUT")!;
  expect(walk).toMatchObject({ durationMin: 30, plannedTime: "18:00", status: "PLANNED" });
  for (const item of plan.items.filter((i) => i.itemType === "MEAL")) {
    await expect(page.locator(".pd-items")).toContainText(item.meal!.name);
  }
});

test("US-10/US-14: replacing a meal and an exercise creates new versions and changes only that item", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await saveProfile(request, account);
  const meals: { mealId: number; name: string }[] = await call(request, account, "GET", "/meals?limit=100", 200);
  const exercises: { exerciseId: number; name: string }[] = await call(request, account, "GET", "/exercises", 200);
  const id = (name: string) => meals.find((m) => m.name === name)!.mealId;
  const v1: Plan = await call(request, account, "POST", "/plans", 201, {
    date,
    items: [
      { itemType: "MEAL", mealSlot: "BREAKFAST", plannedTime: "08:00", mealId: id("Oatmeal with banana") },
      { itemType: "MEAL", mealSlot: "DINNER", plannedTime: "19:00", mealId: id("Pork with potatoes") },
      {
        itemType: "WORKOUT",
        plannedTime: "18:00",
        exerciseId: exercises.find((e) => e.name === "Yoga")!.exerciseId,
        durationMin: 30,
      },
    ],
  });
  await signIn(page, account);

  // meal replacement (US-10)
  await page.goto(`/plan?date=${date}`);
  await row(page, "Pork with potatoes").getByRole("link", { name: "Replace" }).click();
  await expect(page.getByRole("heading", { name: "Suitable options" })).toBeVisible();
  const option = page.locator(".rp-option").first();
  const chosenMeal = (await option.locator("h3").textContent())!;
  await option.click();
  await expect(option).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(page.getByText(/Version 2 · meal replaced/)).toBeVisible();
  await expect(row(page, chosenMeal)).toBeVisible();

  // exercise replacement (US-14)
  await row(page, "Yoga").getByRole("link", { name: "Replace" }).click();
  await expect(page.getByRole("heading", { name: "Suitable options" })).toBeVisible();
  const exerciseOption = page.locator(".rp-option").first();
  const chosenExercise = (await exerciseOption.locator("h3").textContent())!;
  await exerciseOption.click();
  await page.getByRole("button", { name: "Confirm replacement" }).click();
  await expect(page.getByText(/Version 3 · exercise replaced/)).toBeVisible();

  const v3 = await storedPlan(request, account);
  expect(v3.activeVersion).toBe(3);
  expect(v3.changeReason).toBe("EXERCISE_REPLACEMENT");
  const dinner = v3.items.find((i) => i.mealSlot === "DINNER")!;
  expect(dinner.meal!.name).toBe(chosenMeal);
  expect(dinner.meal!.name).not.toBe("Pork with potatoes");
  expect(v3.items.find((i) => i.itemType === "WORKOUT")!.exercise!.name).toBe(chosenExercise);
  // the other item is unchanged and keeps its identity across versions
  const breakfast = (p: Plan) => p.items.find((i) => i.mealSlot === "BREAKFAST")!;
  expect(breakfast(v3)).toMatchObject({
    itemKey: breakfast(v1).itemKey,
    plannedKcal: breakfast(v1).plannedKcal,
    meal: { name: "Oatmeal with banana" },
  });
});

test("US-13/US-15: item statuses are recorded once; a missed workout requires recovery", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await saveProfile(request, account);
  const meals: { mealId: number; name: string }[] = await call(request, account, "GET", "/meals?limit=100", 200);
  const exercises: { exerciseId: number; name: string }[] = await call(request, account, "GET", "/exercises", 200);
  const created: Plan = await call(request, account, "POST", "/plans", 201, {
    date,
    items: [
      {
        itemType: "MEAL",
        mealSlot: "BREAKFAST",
        plannedTime: "08:00",
        mealId: meals.find((m) => m.name === "Oatmeal with banana")!.mealId,
      },
      {
        itemType: "WORKOUT",
        plannedTime: "18:00",
        exerciseId: exercises.find((e) => e.name === "Brisk walking")!.exerciseId,
        durationMin: 30,
      },
    ],
  });
  // what was eaten is logged first and linked to the planned meal (US-06), then the meal is confirmed (US-13)
  const planned = created.items.find((i) => i.mealSlot === "BREAKFAST")!;
  await call(request, account, "POST", "/food-entries", 201, {
    date,
    mealSlot: "BREAKFAST",
    inputSource: "MANUAL",
    foodName: "Oatmeal with banana",
    portionG: 350,
    kcal: planned.plannedKcal,
    proteinG: 17,
    fatG: 9,
    carbsG: 72,
    planItemKey: planned.itemKey,
  });
  await signIn(page, account);
  await page.goto(`/plan?date=${date}`);

  await row(page, "Oatmeal with banana").getByRole("button", { name: "Confirm eaten" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Status recorded." })).toBeVisible();
  await expect(row(page, "Oatmeal with banana").locator(".pd-status")).toHaveText("Completed");
  // the confirmed meal matches the plan: no deviation, no recovery yet (US-15, 200 kcal threshold)
  await expect(page.getByRole("link", { name: "Review recovery" })).toHaveCount(0);
  // a recorded item offers no further status actions
  await expect(row(page, "Oatmeal with banana").getByRole("button")).toHaveCount(0);

  await row(page, "Brisk walking").getByRole("button", { name: "Missed" }).click();
  await expect(row(page, "Brisk walking").locator(".pd-status")).toHaveText("Missed");
  await expect(page.getByRole("link", { name: "Review recovery" })).toBeVisible();

  const plan = await storedPlan(request, account);
  expect(plan.items.map((i) => i.status).sort()).toEqual(["COMPLETED", "MISSED"]);
  expect(plan.recoveryRequired).toBe(true);
  expect(plan.activeVersion).toBe(1); // a status is not a new plan version
  const deviations = await call(request, account, "GET", `/plans/${plan.planId}/deviations`, 200);
  expect(deviations.map((d: { type: string }) => d.type)).toContain("ITEM_MISSED");

  // the API refuses a second status for the same item (409)
  const breakfast = plan.items.find((i) => i.mealSlot === "BREAKFAST")!;
  const again = await request.post(
    `${process.env.VEYA_API_URL ?? "http://localhost:8080"}/api/v1/plans/${plan.planId}/items/${breakfast.itemKey}/status`,
    { data: { status: "SKIPPED" }, headers: { Authorization: `Bearer ${account.token}` } },
  );
  expect(again.status()).toBe(409);
  expect((await again.json()).code).toBe("STATUS_ALREADY_RECORDED");
});

test("Q14: a meal confirmed without a diary entry is 'not recorded', not 0 kcal; logging it later is evaluated", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await saveProfile(request, account);
  const meals: { mealId: number; name: string }[] = await call(request, account, "GET", "/meals?limit=100", 200);
  const created: Plan = await call(request, account, "POST", "/plans", 201, {
    date,
    items: [
      {
        itemType: "MEAL",
        mealSlot: "BREAKFAST",
        plannedTime: "08:00",
        mealId: meals.find((m) => m.name === "Oatmeal with banana")!.mealId,
      },
    ],
  });
  const breakfast = created.items[0];
  await signIn(page, account);
  await page.goto(`/plan?date=${date}`);

  await row(page, "Oatmeal with banana").getByRole("button", { name: "Confirm eaten" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Nutrition was not logged" })).toBeVisible();
  await expect(row(page, "Oatmeal with banana").locator(".pd-status")).toHaveText("Completed");
  await expect(row(page, "Oatmeal with banana")).toContainText("Nutrition not recorded");
  // no deviation from a missing entry: recovery is not offered
  await expect(page.getByRole("link", { name: "Review recovery" })).toHaveCount(0);
  await page.reload();
  await expect(row(page, "Oatmeal with banana")).toContainText("Nutrition not recorded");
  expect((await storedPlan(request, account)).recoveryRequired).toBe(false);
  expect(await call(request, account, "GET", `/food-entries?date=${date}`, 200)).toEqual([]);

  // logging it later: the entry links to the confirmed meal and is compared with the plan
  await row(page, "Oatmeal with banana").getByRole("link", { name: "Log what I ate" }).click();
  await expect(page.getByLabel("Planned meal")).toHaveValue(breakfast.itemKey);
  await page.getByRole("button", { name: "Manual entry" }).click();
  await page.getByLabel("Food or meal name").fill("Big oatmeal bowl");
  await page.getByLabel("Calories per 100 g").fill("270");
  await page.getByLabel("Amount (g)").fill("250");
  await page.getByRole("button", { name: "Add to diary" }).click();
  await expect(page.locator(".nt-entry").filter({ hasText: "Big oatmeal bowl" })).toContainText("675 kcal");
  await expect(page.getByRole("link", { name: /review plan adjustment/i })).toBeVisible();

  await page.goto(`/plan?date=${date}`);
  await expect(row(page, "Oatmeal with banana")).toContainText("Logged: 675 kcal");
  await expect(page.getByRole("link", { name: "Review recovery" })).toBeVisible();
  const plan = await storedPlan(request, account);
  const deviations = await call(request, account, "GET", `/plans/${plan.planId}/deviations`, 200);
  expect(deviations).toHaveLength(1);
  expect(deviations[0]).toMatchObject({ type: "KCAL_DIFFERENCE", itemKey: breakfast.itemKey });
  expect(deviations[0].kcalDifference).toBeCloseTo(675 - breakfast.plannedKcal!, 1);
});
