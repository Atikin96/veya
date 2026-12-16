import { test, expect, type APIRequestContext } from "@playwright/test";
import { PAST_DAY, call, createAccount, saveProfile, signIn, type TestAccount } from "./support";

/**
 * US-05 / US-31: packaged products from the external food provider. In CI the API's Open Food Facts adapter talks to
 * the deterministic stub infra/e2e/off_stub.py (invented "E2E ..." products), never to the public service.
 */

const date = PAST_DAY;

async function requireProvider(request: APIRequestContext, account: TestAccount) {
  const probe = await call(request, account, "GET", "/foods?q=e2e%20probe", 200);
  // CI always runs with the stub (infra/e2e/compose.off-stub.yml); a local stack may have the provider disabled
  test.skip(!process.env.CI && probe.providerStatus === "DISABLED", "food provider not enabled on this stack");
  expect(probe.providerStatus).toBe("NOT_REQUESTED");
}

test("US-05: a packaged product is found on request, normalized per 100 g with attribution, and logged", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await saveProfile(request, account);
  await requireProvider(request, account);
  await signIn(page, account);
  await page.goto(`/nutrition?date=${date}`);

  await page.getByLabel("Name or brand").fill("e2e oat");
  await page.getByRole("button", { name: "Search packaged products (Open Food Facts)" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Includes packaged products from Open Food Facts" })).toBeVisible();

  // kJ-only product -> kcal (209.2 kJ = 50 kcal); per-serving product (40 g) -> per 100 g
  const drink = page.locator(".nt-result").filter({ hasText: "E2E Oat Drink (E2E Test Brand)" });
  await expect(drink).toContainText("50 kcal · P 1 · F 1.5 · C 6.6 · Open Food Facts (openfoodfacts.org), ODbL");
  await expect(page.locator(".nt-result").filter({ hasText: "E2E Oat Bar" })).toContainText("450 kcal · P 20 · F 15 · C 55");
  // duplicate barcode, incomplete and implausible products are not offered (nothing replaced by 0)
  await expect(page.locator(".nt-result").filter({ hasText: /duplicate|incomplete|implausible/ })).toHaveCount(0);

  await drink.click();
  await page.getByLabel("Amount (g)").fill("250");
  await page.getByLabel("Meal", { exact: true }).selectOption("BREAKFAST");
  await page.getByRole("button", { name: "Add to diary" }).click();
  await expect(page.locator(".nt-entry").filter({ hasText: "E2E Oat Drink" })).toContainText("250 g · 125 kcal");

  const entries = await call(request, account, "GET", `/food-entries?date=${date}`, 200);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ inputSource: "CATALOG", foodName: "E2E Oat Drink (E2E Test Brand)", kcal: 125 });
  // the product is now in the local catalogue (source PROVIDER) and found without asking the provider again
  const local = await call(request, account, "GET", "/foods?q=e2e%20oat%20drink", 200);
  expect(local.providerStatus).toBe("NOT_REQUESTED");
  expect(local.items).toEqual([
    expect.objectContaining({ foodId: entries[0].foodId, source: "PROVIDER", kcalPer100g: 50 }),
  ]);
});

test("US-31: when the provider fails, the unavailable state is explicit and manual entry stays available", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await saveProfile(request, account);
  await requireProvider(request, account);
  await signIn(page, account);
  await page.goto(`/nutrition?date=${date}`);

  await page.getByLabel("Name or brand").fill("e2e-error");
  await page.getByRole("button", { name: "Search packaged products (Open Food Facts)" }).click();
  await expect(page.getByText("Food search is unavailable right now. You can enter the food manually.")).toBeVisible();

  await page.getByRole("button", { name: "Manual entry" }).click();
  await page.getByLabel("Food or meal name").fill("Homemade granola");
  await page.getByLabel("Calories per 100 g").fill("450");
  await page.getByLabel("Amount (g)").fill("60");
  await page.getByRole("button", { name: "Add to diary" }).click();
  await expect(page.locator(".nt-entry").filter({ hasText: "Homemade granola" })).toContainText("60 g · 270 kcal");
});
