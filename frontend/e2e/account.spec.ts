import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { API, PAST_DAY, createAccount, send, signIn, uc01Day } from "./support";

/** G. Account management (US-04, LEG-4, LEG-6): data export, account deletion and rejection of further access. */

test("LEG-4: the export downloads the user's own records as JSON", async ({ page, request }) => {
  const account = await createAccount(request);
  await uc01Day(request, account, PAST_DAY);
  await signIn(page, account);

  await page.goto("/settings?tab=privacy");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export my data (JSON)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^veya-export-\d{4}-\d{2}-\d{2}\.json$/);

  const data = JSON.parse(await readFile((await file.path())!, "utf-8"));
  expect(data.account.email).toBe(account.email);
  expect(JSON.stringify(data)).not.toContain(account.password); // never exported
  // nested records use the database column names (DataExport schema, decision Q6)
  expect(data.profile.energy_target_kcal).toBe(1900);
  expect(data.plans).toHaveLength(1);
  expect(data.plans[0].date).toBe(PAST_DAY);
  expect(data.foodEntries.map((e: { food_name: string }) => e.food_name)).toEqual(["Office pizza"]);
  expect(data.activityEntries).toHaveLength(1);
  expect(data.dailyConstraints[0]).toMatchObject({ constraint_date: PAST_DAY, available_time_min: 40 });
});

test("US-04: deleting the account needs an explicit confirmation, erases it and rejects the old session", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await uc01Day(request, account, PAST_DAY);
  await signIn(page, account);
  await page.goto("/settings?tab=privacy");

  // the first click only asks for confirmation; cancelling keeps everything
  await page.getByRole("button", { name: "Delete account" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect((await send(request, account.token, "GET", "/me")).status).toBe(200);

  await page.getByRole("button", { name: "Delete account" }).click();
  await page.getByRole("button", { name: "Yes, delete permanently" }).click();
  await expect(page).toHaveURL(/\/login/);

  // the previous token no longer gives access to anything, and the credentials no longer work
  for (const path of ["/me", "/me/profile", `/plans?date=${PAST_DAY}`, `/food-entries?date=${PAST_DAY}`]) {
    expect((await send(request, account.token, "GET", path)).status, path).toBe(401);
  }
  const login = await request.post(`${API}/api/v1/auth/login`, {
    data: { email: account.email, password: account.password },
  });
  expect(login.status()).toBe(401);

  // the browser session is gone too: protected pages ask for sign-in
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});

test("LEG-2: a withdrawn consent can be granted again from the privacy settings", async ({ page, request }) => {
  const account = await createAccount(request);
  await signIn(page, account);
  await page.goto("/settings?tab=privacy");

  const withdraw = page.getByRole("button", { name: /withdraw/i }).first();
  await expect(withdraw).toBeVisible();
  await withdraw.click();
  await expect(page.getByRole("button", { name: /give consent|grant|accept/i }).first()).toBeVisible();
  let consents = (await send(request, account.token, "GET", "/me/consents")).body;
  expect(consents.filter((c: { withdrawnAt: string | null }) => c.withdrawnAt !== null)).toHaveLength(1);

  await page.getByRole("button", { name: /give consent|grant|accept/i }).first().click();
  await expect(page.getByRole("button", { name: /withdraw/i })).toHaveCount(2);
  consents = (await send(request, account.token, "GET", "/me/consents")).body;
  expect(consents.filter((c: { withdrawnAt: string | null }) => c.withdrawnAt === null)).toHaveLength(2);
});
