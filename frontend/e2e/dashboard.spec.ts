import { test, expect, type Route } from "@playwright/test";
import { PAST_DAY, call, catalogue, createAccount, saveProfile, signIn, type TestAccount } from "./support";

/**
 * F. Dashboard (US-20, US-24, NFR-04, NFR-13): the displayed numbers are compared with the API's day summary, and
 * loading and error states are produced deterministically by holding or failing the summary request in the browser.
 */

const date = PAST_DAY;
const SUMMARY = "**/api/v1/days/*/summary";

async function dayWithData(request: Parameters<typeof call>[0]): Promise<TestAccount> {
  const account = await createAccount(request);
  await saveProfile(request, account); // 1900 kcal target
  const c = await catalogue(request, account);
  const plan = await call(request, account, "POST", "/plans", 201, {
    date,
    items: [
      { itemType: "MEAL", mealSlot: "BREAKFAST", plannedTime: "08:00", mealId: c.meal("Oatmeal with banana") },
      { itemType: "MEAL", mealSlot: "DINNER", plannedTime: "19:00", mealId: c.meal("Lentil soup") },
      { itemType: "WORKOUT", plannedTime: "18:00", exerciseId: c.exercise("Brisk walking"), durationMin: 40 },
    ],
  });
  await call(request, account, "POST", "/food-entries", 201, {
    date,
    mealSlot: "BREAKFAST",
    inputSource: "MANUAL",
    foodName: "Porridge",
    portionG: 300,
    kcal: 412.5,
    proteinG: 15.2,
    fatG: 8.4,
    carbsG: 70.1,
    planItemKey: plan.items.find((i: { mealSlot: string }) => i.mealSlot === "BREAKFAST").itemKey,
  });
  await call(request, account, "POST", "/activity-entries", 201, {
    date,
    exerciseId: c.exercise("Brisk walking"),
    status: "COMPLETED",
    durationMin: 25,
    planItemKey: plan.items.find((i: { itemType: string }) => i.itemType === "WORKOUT").itemKey,
  });
  return account;
}

const kcal = (n: number) => Math.round(n).toLocaleString("en-US");

test("US-20: every number on the dashboard matches the server's day summary", async ({ page, request }) => {
  const account = await dayWithData(request);
  const summary = await call(request, account, "GET", `/days/${date}/summary`, 200);
  await signIn(page, account);

  await page.goto(`/?date=${date}`);
  const nutrition = page.locator(".nutrition-card");
  await expect(nutrition.locator(".calories-chart-center strong")).toHaveText(kcal(summary.nutrition.consumedKcal));
  await expect(nutrition.locator(".remaining-info strong")).toHaveText(kcal(summary.nutrition.remainingKcal));
  await expect(nutrition).toContainText(`of ${kcal(summary.nutrition.targetKcal)} kcal goal`);
  await expect(nutrition).toContainText(`${kcal(summary.nutrition.plannedKcal)} kcal`);
  await expect(nutrition).toContainText(`${Math.round(summary.nutrition.consumedProteinG)} g`);
  await expect(page.getByText(`${summary.openItems} item${summary.openItems === 1 ? "" : "s"} still open`)).toBeVisible();
  await expect(
    page.getByText(
      `${summary.activity.completedWorkoutMin} of ${summary.activity.plannedWorkoutMin} planned minutes done`,
    ),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: `Plan version ${summary.plan.activeVersion}` })).toBeVisible();
  // the summary itself is consistent with the stored records
  expect(summary.nutrition.consumedKcal).toBe(412.5);
  expect(summary.nutrition.remainingKcal).toBe(1900 - 412.5);
  expect(summary.activity).toEqual({ plannedWorkoutMin: 40, completedWorkoutMin: 25 });
  expect(summary.openItems).toBe(2); // breakfast (logged but not confirmed) and dinner; the walk is completed
});

test("NFR-04: a slow summary shows a loading state until the data arrives", async ({ page, request }) => {
  const account = await dayWithData(request);
  await signIn(page, account);

  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(SUMMARY, async (route: Route) => {
    await held;
    await route.continue();
  });

  await page.goto(`/?date=${date}`);
  const loading = page.getByText("Loading your day...");
  await expect(loading).toBeVisible();
  await expect(loading).toHaveAttribute("aria-busy", "true");
  // the date navigation stays usable while loading
  await expect(page.getByRole("button", { name: /^Mon 16$/ })).toBeEnabled();
  release();
  await expect(loading).toBeHidden();
  await expect(page.locator(".calories-chart-center strong")).toHaveText("413");
});

test("NFR-13: a server error and an unreachable server are shown as clear messages", async ({ page, request }) => {
  const account = await createAccount(request);
  await signIn(page, account);

  await page.route(SUMMARY, (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/problem+json",
      body: JSON.stringify({
        type: "about:blank",
        title: "Internal error",
        status: 500,
        detail: "An unexpected error occurred.",
        code: "INTERNAL_ERROR",
      }),
    }),
  );
  await page.goto(`/?date=${date}`);
  await expect(page.getByRole("alert")).toContainText("An unexpected error occurred.");

  await page.unroute(SUMMARY);
  await page.route(SUMMARY, (route) => route.abort("connectionrefused"));
  await page.getByRole("button", { name: /^Tue 17$/ }).click();
  await expect(page.getByRole("alert")).toContainText(/cannot be reached/i);
  // no invented numbers are shown instead of the missing data
  await expect(page.locator(".nutrition-card")).toHaveCount(0);
});

test("a day pressed while the summary is loading is still chosen when the data arrives (P1 limitation)", async ({
  page,
  request,
}) => {
  const account = await dayWithData(request);
  await signIn(page, account);

  // hold the summary of the 17th; the user presses "Mon 16" while it loads and releases after it has arrived
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/days/2026-11-17/summary", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/?date=2026-11-17");
  await expect(page.getByText("Loading your day...")).toBeVisible();
  const box = (await page.getByRole("button", { name: /^Mon 16$/ }).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  release();
  await expect(page.getByText("Loading your day...")).toBeHidden();
  // before the fix the date strip was re-created here, so the press and the release hit different elements
  await page.mouse.up();

  await expect(page).toHaveURL(/date=2026-11-16/);
  await expect(page.getByRole("button", { name: /^Mon 16$/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".calories-chart-center strong")).toHaveText("413");
});

test("a late summary for a previously chosen day never replaces the current day", async ({ page, request }) => {
  const account = await dayWithData(request);
  await signIn(page, account);

  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/days/2026-11-17/summary", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/?date=2026-11-17");
  await expect(page.getByText("Loading your day...")).toBeVisible();
  await page.getByRole("button", { name: /^Mon 16$/ }).click();
  await expect(page.locator(".calories-chart-center strong")).toHaveText("413");

  release(); // the answer for the 17th (nothing eaten) arrives after the 16th is shown
  await page.waitForResponse("**/api/v1/days/2026-11-17/summary");
  await expect(page.getByRole("button", { name: /^Mon 16$/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".calories-chart-center strong")).toHaveText("413");
});

test("US-20: the dashboard links lead to the matching day in the diary and the plan", async ({ page, request }) => {
  const account = await dayWithData(request);
  await signIn(page, account);
  await page.goto(`/?date=${date}`);

  await page.getByRole("link", { name: "Go to diary →" }).click();
  await expect(page).toHaveURL(new RegExp(`/nutrition\\?date=${date}`));
  await expect(page.locator(".nt-entry").filter({ hasText: "Porridge" })).toBeVisible();

  await page.goBack();
  await page.getByRole("link", { name: "Open the plan →" }).click();
  await expect(page).toHaveURL(new RegExp(`/plan\\?date=${date}`));
  await expect(page.getByText("Lentil soup")).toBeVisible();
});
