import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { PAST_DAY, createAccount, signIn, slot, uc01Day, type Plan } from "./support";

/**
 * NFR-05 / NFR-06 / US-23 / US-26 / LEG-9: automated accessibility (axe-core, WCAG 2.1 A and AA rules, including
 * 4.5:1 colour contrast) and responsive layout checks of the major screens with real data, plus a keyboard-only
 * sign-in and recovery decision. axe-core is the rule engine Lighthouse uses, but this is not a Lighthouse score;
 * manual checks (screen reader, zoom) are still needed for full WCAG conformance.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function pages(page: Page, plan: Plan): Promise<[string, string, string][]> {
  return [
    ["dashboard", `/?date=${PAST_DAY}`, "Your daily plan needs an adjustment."],
    ["plan", `/plan?date=${PAST_DAY}`, "Plan for Monday 16 November"],
    ["recovery", `/recovery/${plan.planId}`, "Bring your plan back into rhythm"],
    ["replacement", `/plan/${plan.planId}/items/${slot(plan, "BREAKFAST").itemKey}/replace`, "Suitable options"],
    ["nutrition", `/nutrition?date=${PAST_DAY}`, "Nutrition"],
    ["workouts", `/workouts?date=${PAST_DAY}`, "Move at your own pace"],
    ["day review", `/history?date=${PAST_DAY}`, "Day review"],
    ["settings: profile", "/settings?tab=profile", "Goal and nutrition targets"],
    ["settings: day", `/settings?tab=day`, "Constraints of a day"],
    ["settings: privacy", "/settings?tab=privacy", "Delete account"],
  ];
}

async function axe(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return result.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
  }));
}

test.describe("accessibility and responsive layout", () => {
  test("NFR-06: sign-in and registration have no WCAG 2.1 A/AA violations", async ({ page }, testInfo) => {
    const found: Record<string, unknown> = {};
    for (const path of ["/login", "/register"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      found[path] = await axe(page);
    }
    await testInfo.attach("axe-public.json", { body: JSON.stringify(found, null, 2), contentType: "application/json" });
    expect(found).toEqual({ "/login": [], "/register": [] });
  });

  test("NFR-06: the signed-in screens have no WCAG 2.1 A/AA violations", async ({ page, request }, testInfo) => {
    const account = await createAccount(request);
    const plan = await uc01Day(request, account, PAST_DAY);
    await signIn(page, account);

    const found: Record<string, unknown> = {};
    for (const [name, path, heading] of await pages(page, plan)) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible();
      found[name] = await axe(page);
    }
    await testInfo.attach("axe-app.json", { body: JSON.stringify(found, null, 2), contentType: "application/json" });
    expect(Object.fromEntries(Object.entries(found).filter(([, v]) => (v as unknown[]).length > 0))).toEqual({});
  });

  for (const width of [360, 768, 1280]) {
    test(`NFR-05: no horizontal scrolling at ${width} px on the major screens`, async ({ page, request }) => {
      const account = await createAccount(request);
      const plan = await uc01Day(request, account, PAST_DAY);
      await page.setViewportSize({ width, height: 900 });
      await signIn(page, account);

      const overflowing: Record<string, number> = {};
      const violations: Record<string, unknown> = {};
      for (const [name, path, heading] of await pages(page, plan)) {
        await page.goto(path);
        await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible();
        const scroll = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (scroll > 0) overflowing[name] = scroll;
        if (width === 360) {
          // the phone layout hides texts and menus: check it with axe as well
          const found = await axe(page);
          if (found.length > 0) violations[name] = found;
        }
      }
      expect(overflowing, `pages wider than ${width} px (overflow in px)`).toEqual({});
      expect(violations, `WCAG violations at ${width} px`).toEqual({});
    });
  }

  test("US-26: sign-in and a recovery decision work with the keyboard only", async ({ page, request }) => {
    const account = await createAccount(request);
    const plan = await uc01Day(request, account, PAST_DAY);

    await page.goto("/login");
    await page.getByLabel("Email").focus();
    await page.keyboard.type(account.email);
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
    await page.keyboard.type(account.password);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();

    await page.goto(`/recovery/${plan.planId}`);
    await expect(page.getByRole("heading", { name: "Bring your plan back into rhythm" })).toBeVisible();
    // tab to the decision and confirm with the keyboard; focus is always visible on the way
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press("Tab");
      const focused = page.locator(":focus");
      const outline = await focused.evaluate((el) => {
        const s = getComputedStyle(el);
        return s.outlineStyle !== "none" && s.outlineWidth !== "0px" ? "outline" : s.boxShadow !== "none" ? "shadow" : "";
      });
      expect(outline, `visible focus on ${await focused.evaluate((el) => el.outerHTML.slice(0, 80))}`).not.toBe("");
      if ((await focused.textContent())?.includes("Accept changes")) break;
    }
    await expect(page.getByRole("button", { name: "Accept changes" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Version 2 · recovery proposal accepted/)).toBeVisible();
  });
});
