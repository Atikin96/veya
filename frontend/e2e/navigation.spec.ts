import { test, expect } from "@playwright/test";
import { createAccount, signIn } from "./support";

test("a new user signs in, sees the welcome dashboard and opens the diary", async ({ page, request }) => {
  const account = await createAccount(request);

  await signIn(page, account);

  await expect(page.getByRole("heading", { name: /welcome to veya/i })).toBeVisible();
  await page.getByRole("link", { name: "Nutrition" }).first().click();
  await expect(page.getByRole("heading", { name: "Nutrition", exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Day review" }).click();
  await expect(page.getByRole("heading", { name: "Day review" })).toBeVisible();
  await expect(page.getByText("Nothing was logged for this day.")).toBeVisible();
});
