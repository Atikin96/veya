import { test, expect, type Page } from "@playwright/test";
import {
  API,
  PAST_DAY,
  call,
  createAccount,
  exportedPlan,
  saveProfile,
  signIn,
  slot,
  uc01Day,
  uc01Plan,
  type Plan,
} from "./support";

/**
 * E. Dynamic Plan Recovery end to end (US-15..US-19, UC-01, NFR-09, NFR-10, KPI-4): the UC-01 deviation is created
 * through the API, the user reviews and decides in the browser, and the stored plan versions, decisions and frozen
 * items are verified afterwards. The day is a fixed past date so the result never depends on the time of the run.
 */

const date = PAST_DAY;

async function openReviewFromDashboard(page: Page) {
  await page.goto(`/?date=${date}`);
  await expect(page.getByRole("heading", { name: "Your daily plan needs an adjustment." })).toBeVisible();
  const started = Date.now();
  await page.getByRole("link", { name: "Review the rest of the day" }).click(); // user action 1
  await expect(page.getByRole("heading", { name: "Bring your plan back into rhythm" })).toBeVisible();
  return Date.now() - started;
}

/** Completed (frozen) items must be identical in the new version: same key, meal, kcal and status (US-16). */
function expectFrozenItemsKept(before: Plan, after: Plan) {
  const lunchAfter = slot(after, "LUNCH");
  expect(lunchAfter).toEqual(slot(before, "LUNCH"));
  expect(lunchAfter.status).toBe("COMPLETED");
  expect(slot(after, "BREAKFAST")).toEqual(slot(before, "BREAKFAST"));
}

test("US-18 ACCEPT: the proposal becomes version 2 in two user actions; frozen items and diary are kept", async ({
  page,
  request,
}, testInfo) => {
  const account = await createAccount(request);
  const before = await uc01Day(request, account, date);
  const diaryBefore = await call(request, account, "GET", `/food-entries?date=${date}`, 200);
  await signIn(page, account);

  const visibleMs = await openReviewFromDashboard(page);
  testInfo.annotations.push({ type: "KPI-4 proposal visible after the click (ms)", description: String(visibleMs) });
  expect(visibleMs).toBeLessThanOrEqual(3000); // KPI-4: visible <= 3 s

  // every change has a human-readable reason (US-17); the dinner with fish is replaced
  const dinner = page.locator(".pr-item").filter({ hasText: "Replace dinner" });
  await expect(dinner).toContainText("Salmon with potatoes");
  await expect(dinner).toContainText(/fish/i);
  await page.getByRole("button", { name: "Accept changes" }).click(); // user action 2 (KPI-4: <= 3)

  await expect(page).toHaveURL(new RegExp(`/plan\\?date=${date}`));
  await expect(page.getByText(/Version 2 · recovery proposal accepted ·/)).toBeVisible();

  const after: Plan = await call(request, account, "GET", `/plans/${before.planId}`, 200);
  expect(after).toMatchObject({ activeVersion: 2, changeReason: "RECOVERY_ACCEPTED", recoveryRequired: false });
  expectFrozenItemsKept(before, after);
  expect(slot(after, "DINNER").meal!.name).not.toBe("Salmon with potatoes");
  // confirmed actual records are separate from the plan and unchanged by the decision
  expect(await call(request, account, "GET", `/food-entries?date=${date}`, 200)).toEqual(diaryBefore);

  const history = await exportedPlan(request, account, date);
  expect(history.versions.map((v) => [v.version, v.reason])).toEqual([
    [1, "INITIAL_PLAN"],
    [2, "RECOVERY_ACCEPTED"],
  ]);
  expect(history.decisions.map((d) => d.decision)).toEqual(["ACCEPT"]);
});

test("US-18 REJECT: declining keeps the active plan unchanged and records the decision", async ({ page, request }) => {
  const account = await createAccount(request);
  const before = await uc01Day(request, account, date);
  await signIn(page, account);

  await openReviewFromDashboard(page);
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(page.locator(".pr-success")).toBeVisible();

  const after: Plan = await call(request, account, "GET", `/plans/${before.planId}`, 200);
  expect(after.activeVersion).toBe(1);
  expect(after.items).toEqual(before.items);
  const history = await exportedPlan(request, account, date);
  expect(history.versions).toHaveLength(1);
  expect(history.decisions.map((d) => d.decision)).toEqual(["REJECT"]);
});

test("US-18 EDIT: per-change choices are applied exactly; a skipped change keeps the original", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  const before = await uc01Day(request, account, date);
  await signIn(page, account);
  await openReviewFromDashboard(page);

  const dinner = page.locator(".pr-item").filter({ hasText: "Replace dinner" });
  const added = page.locator(".pr-item").filter({ hasText: "Add workout" });
  await expect(dinner).toContainText("Salmon with potatoes");
  await page.getByRole("button", { name: "Edit changes" }).click();
  await dinner.getByLabel("Portion, %").fill("75");
  await dinner.getByLabel("Time").fill("19:00");
  await added.getByLabel("Do not add").check();
  await expect(page.getByText("1 of 2 changes will be applied.")).toBeVisible();
  await page.getByRole("button", { name: "Save edited plan" }).click();

  await expect(page).toHaveURL(new RegExp(`/plan\\?date=${date}`));
  await expect(page.getByText(/Version 2 · recovery proposal accepted with your edits/)).toBeVisible();
  await expect(page.getByText("Salmon with potatoes")).toHaveCount(0);

  const after: Plan = await call(request, account, "GET", `/plans/${before.planId}`, 200);
  expect(after).toMatchObject({ activeVersion: 2, changeReason: "RECOVERY_EDITED", recoveryRequired: false });
  expectFrozenItemsKept(before, after);
  const newDinner = slot(after, "DINNER");
  expect(newDinner.plannedTime).toBe("19:00");
  expect(newDinner.meal!.name).not.toBe("Salmon with potatoes");
  // the proposed extra workout was not added: the only workout is still the skipped run
  expect(after.items.filter((i) => i.itemType === "WORKOUT").map((i) => i.status)).toEqual(["SKIPPED"]);
  // the stored dinner is 75 % of the full portion of the chosen meal
  const meals: { mealId: number; kcal: number }[] = await call(request, account, "GET", "/meals?limit=100", 200);
  const full = meals.find((m) => m.mealId === newDinner.meal!.mealId)!;
  expect(newDinner.plannedKcal!).toBeCloseTo(full.kcal * 0.75, 0);

  const history = await exportedPlan(request, account, date);
  expect(history.versions.map((v) => v.reason)).toEqual(["INITIAL_PLAN", "RECOVERY_EDITED"]);
  expect(history.decisions.map((d) => d.decision)).toEqual(["EDIT"]);
});

test("US-18 EDIT: an invalid edit cannot be saved and nothing changes", async ({ page, request }) => {
  const account = await createAccount(request);
  const before = await uc01Day(request, account, date);
  await signIn(page, account);
  await openReviewFromDashboard(page);

  const dinner = page.locator(".pr-item").filter({ hasText: "Replace dinner" });
  await page.getByRole("button", { name: "Edit changes" }).click();
  await dinner.getByLabel("Portion, %").fill("300");
  await expect(page.getByRole("button", { name: "Save edited plan" })).toBeDisabled();

  const after: Plan = await call(request, account, "GET", `/plans/${before.planId}`, 200);
  expect(after.activeVersion).toBe(1);
});

test("US-18/NFR-10: a decision on an outdated proposal gets 409, changes nothing and offers a new proposal", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  const before = await uc01Day(request, account, date);
  await signIn(page, account);
  await openReviewFromDashboard(page);

  // meanwhile the plan changes elsewhere (another device): a second proposal is accepted -> version 2
  const other = await call(request, account, "POST", `/plans/${before.planId}/recovery-proposals`, 201, {
    baseVersion: 1,
  });
  await call(request, account, "POST", `/recovery-proposals/${other.proposalId}/decision`, 200, {
    decision: "ACCEPT",
    baseVersion: 1,
  });

  await page.getByRole("button", { name: "Accept changes" }).click();
  await expect(page.locator(".pr-alert")).toContainText("Nothing was saved.");
  await expect(page.getByRole("button", { name: "Accept changes" })).toBeDisabled();

  const after: Plan = await call(request, account, "GET", `/plans/${before.planId}`, 200);
  expect(after.activeVersion).toBe(2); // only the other decision was applied
  const history = await exportedPlan(request, account, date);
  expect(history.versions).toHaveLength(2);
  expect(history.decisions.map((d) => d.decision)).toEqual(["ACCEPT"]);

  await page.getByRole("button", { name: "Create a new proposal" }).click();
  await expect(page.getByRole("heading", { name: "Your plan is on track" })).toBeVisible();
});

test("US-19: with no feasible adjustment the user sees the blocking constraint and the plan is kept", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await saveProfile(request, account);
  const plan = await uc01Plan(request, account, date);
  // only 2 minutes are left for the rest of the day: no remaining meal or workout fits
  await call(request, account, "PUT", `/constraints/${date}`, 200, {
    availableTimeMin: 2,
    availableEquipment: [],
    availableIngredients: [],
    excludedIngredients: [],
  });
  await signIn(page, account);

  await page.goto(`/recovery/${plan.planId}`);
  await expect(page.getByRole("heading", { name: "No feasible adjustment for the rest of the day" })).toBeVisible();
  await expect(page.getByText(/Your plan has not been changed\./)).toBeVisible();
  await expect(page.getByRole("link", { name: "Change today's conditions" })).toBeVisible();

  const after: Plan = await call(request, account, "GET", `/plans/${plan.planId}`, 200);
  expect(after.activeVersion).toBe(1);
  expect((await exportedPlan(request, account, date)).decisions).toEqual([]);
  const problem = await request.post(`${API}/api/v1/plans/${plan.planId}/recovery-proposals`, {
    headers: { Authorization: `Bearer ${account.token}` },
  });
  expect(problem.status()).toBe(422);
  const body = await problem.json();
  expect(body.code).toBe("RECOVERY_NOT_FEASIBLE");
  expect(body.blockingConstraints[0].type).toBe("TIME");
});
