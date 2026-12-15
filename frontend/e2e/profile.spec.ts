import { test, expect } from "@playwright/test";
import { call, createAccount, signIn } from "./support";

/** B. Profile, goals and daily constraints (US-02, US-03): saved through the UI, persisted by the API. */

test("US-02: profile, targets and permanent exclusions are saved and survive a reload", async ({ page, request }) => {
  const account = await createAccount(request);
  await signIn(page, account);

  await page.goto("/settings?tab=profile");
  await expect(page.getByText("You have not saved a profile yet.")).toBeVisible();
  await page.getByLabel("My goal").selectOption({ label: "Lose weight" });
  await page.getByLabel("Daily energy target").fill("1750");
  await page.getByLabel("Protein").fill("120");
  await page.getByLabel("Fat").fill("55");
  await page.getByLabel("Carbs").fill("180");
  await page.getByRole("group", { name: "Permanent food exclusions" }).getByLabel("Fish", { exact: true }).check();
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByRole("status").filter({ hasText: /saved/i })).toBeVisible();

  const saved = await call(request, account, "GET", "/me/profile", 200);
  expect(saved).toMatchObject({
    goal: "LOSE_WEIGHT",
    energyTargetKcal: 1750,
    proteinTargetG: 120,
    fatTargetG: 55,
    carbsTargetG: 180,
    foodExclusions: ["FISH"],
  });

  await page.reload();
  await expect(page.getByLabel("My goal")).toHaveValue("LOSE_WEIGHT");
  await expect(page.getByLabel("Daily energy target")).toHaveValue("1750");
  await expect(page.getByLabel("Protein")).toHaveValue("120");
  await expect(page.getByRole("group", { name: "Permanent food exclusions" }).getByLabel("Fish", { exact: true })).toBeChecked();
});

test("US-02: an invalid target is rejected with a message and the entered values are kept", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await signIn(page, account);

  await page.goto("/settings?tab=profile");
  await page.getByLabel("My goal").selectOption({ label: "Maintain weight" });
  await page.getByLabel("Daily energy target").fill("1800");
  await page.getByLabel("Protein").fill("5000");
  await page.getByRole("button", { name: "Save profile" }).click();

  await expect(page.getByRole("alert")).toContainText("Protein target must be between 0 and 1000 g.");
  await expect(page.getByLabel("Protein")).toHaveValue("5000");
  await expect(page.getByLabel("Daily energy target")).toHaveValue("1800");
  const profile = await request.get(`${process.env.VEYA_API_URL ?? "http://localhost:8080"}/api/v1/me/profile`, {
    headers: { Authorization: `Bearer ${account.token}` },
  });
  expect(profile.status()).toBe(404); // nothing was saved
});

test("US-03: constraints of a chosen day are saved, reloaded and kept separate per date", async ({
  page,
  request,
}) => {
  const account = await createAccount(request);
  await signIn(page, account);
  const day = "2026-11-20";

  await page.goto("/settings?tab=day");
  await page.getByLabel("Date").fill(day);
  await page.getByLabel("Time available for activity and preparation").fill("45");
  await page.getByRole("group", { name: "Equipment available" }).getByLabel("Dumbbells").check();
  await page.getByRole("group", { name: "Exclude for this day only" }).getByLabel("Milk / dairy").check();
  await page.getByRole("button", { name: "Save constraints" }).click();
  await expect(page.getByRole("status").filter({ hasText: `Constraints for ${day} have been saved.` })).toBeVisible();

  const saved = await call(request, account, "GET", `/constraints/${day}`, 200);
  expect(saved).toMatchObject({
    availableTimeMin: 45,
    availableEquipment: ["DUMBBELLS"],
    excludedIngredients: ["MILK"],
  });

  await page.reload();
  await page.getByLabel("Date").fill(day);
  await expect(page.getByLabel("Time available for activity and preparation")).toHaveValue("45");
  await expect(page.getByRole("group", { name: "Equipment available" }).getByLabel("Dumbbells")).toBeChecked();

  // another day is not affected
  await page.getByLabel("Date").fill("2026-11-21");
  await expect(page.getByLabel("Time available for activity and preparation")).toHaveValue("");
  await expect(page.getByRole("group", { name: "Equipment available" }).getByLabel("Dumbbells")).not.toBeChecked();
});
