import { test, expect } from "@playwright/test";
import { PAST_DAY, call, createAccount, send, signIn, slot, uc01Day, type Plan } from "./support";

/**
 * H. Authorization between accounts (US-30, NFR-08, LEG-3): a second user can neither read nor change the first
 * user's plan, diary, activity or recovery proposal - through the API or the browser - and the owner's data is
 * unchanged afterwards.
 */

test("NFR-08: another account gets 403 for every owned resource and changes nothing", async ({ request }) => {
  const owner = await createAccount(request, "owner");
  const intruder = await createAccount(request, "intruder");
  const plan = await uc01Day(request, owner, PAST_DAY);
  const proposal = await call(request, owner, "POST", `/plans/${plan.planId}/recovery-proposals`, 201, {
    baseVersion: 1,
  });
  const [entry] = await call(request, owner, "GET", `/food-entries?date=${PAST_DAY}`, 200);
  const dinner = slot(plan, "DINNER");
  const before = {
    plan: await call(request, owner, "GET", `/plans/${plan.planId}`, 200),
    entries: await call(request, owner, "GET", `/food-entries?date=${PAST_DAY}`, 200),
  };

  const attempts: [string, "GET" | "POST" | "PATCH" | "DELETE", string, unknown?][] = [
    ["read plan", "GET", `/plans/${plan.planId}`],
    ["read deviations", "GET", `/plans/${plan.planId}/deviations`],
    ["record status", "POST", `/plans/${plan.planId}/items/${dinner.itemKey}/status`, { status: "SKIPPED" }],
    [
      "replace item",
      "POST",
      `/plans/${plan.planId}/items/${dinner.itemKey}/replacement`,
      { baseVersion: 1, mealId: dinner.meal!.mealId },
    ],
    ["create proposal", "POST", `/plans/${plan.planId}/recovery-proposals`, { baseVersion: 1 }],
    ["read proposal", "GET", `/recovery-proposals/${proposal.proposalId}`],
    [
      "accept proposal",
      "POST",
      `/recovery-proposals/${proposal.proposalId}/decision`,
      { decision: "ACCEPT", baseVersion: 1 },
    ],
    ["correct entry", "PATCH", `/food-entries/${entry.entryId}`, { portionG: 10 }],
    ["delete entry", "DELETE", `/food-entries/${entry.entryId}`],
  ];
  for (const [name, method, path, body] of attempts) {
    const response = await send(request, intruder.token, method, path, body);
    expect(response.status, `${name}: ${JSON.stringify(response.body)}`).toBe(403);
    expect(response.body.code, name).toBe("ACCESS_DENIED");
    expect(JSON.stringify(response.body), name).not.toContain("Salmon"); // no owner data in the error
  }

  // date-scoped lists only ever return the caller's own records
  expect(await call(request, intruder, "GET", `/food-entries?date=${PAST_DAY}`, 200)).toEqual([]);
  expect(await call(request, intruder, "GET", `/activity-entries?date=${PAST_DAY}`, 200)).toEqual([]);
  expect((await send(request, intruder.token, "GET", `/plans?date=${PAST_DAY}`)).status).toBe(404);

  // the owner's data is untouched
  expect(await call(request, owner, "GET", `/plans/${plan.planId}`, 200)).toEqual(before.plan);
  expect(await call(request, owner, "GET", `/food-entries?date=${PAST_DAY}`, 200)).toEqual(before.entries);
  expect((await call(request, owner, "GET", `/recovery-proposals/${proposal.proposalId}`, 200)).status).toBe(
    "PENDING",
  );
});

test("NFR-08: in the browser another user's recovery and replacement pages show no data and allow no decision", async ({
  page,
  request,
}) => {
  const owner = await createAccount(request, "owner");
  const intruder = await createAccount(request, "intruder");
  const plan: Plan = await uc01Day(request, owner, PAST_DAY);
  await signIn(page, intruder);

  await page.goto(`/recovery/${plan.planId}`);
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText("Salmon with potatoes")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Accept changes" })).toHaveCount(0);

  await page.goto(`/plan/${plan.planId}/items/${slot(plan, "DINNER").itemKey}/replace`);
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText("Salmon with potatoes")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Confirm replacement" })).toHaveCount(0);

  expect((await call(request, owner, "GET", `/plans/${plan.planId}`, 200)).activeVersion).toBe(1);
});
