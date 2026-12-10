import { expect, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Shared helpers for the browser end-to-end tests. Every test creates its own disposable account (random e-mail and
 * password, never a real or production credential), so tests are independent and can run in parallel; all data comes
 * from the fixed reference catalogue of migration V10 (meals and exercises are looked up by name).
 */

/** The real VEYA API the client talks to (Docker Compose --profile app, or ./mvnw spring-boot:run). */
export const API = process.env.VEYA_API_URL ?? "http://localhost:8080";

/** Local calendar date, as the client sends it (never the UTC date). */
export function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** A fixed past date: tests that do not depend on "today" use it so that they never depend on the time of the run. */
export const PAST_DAY = "2026-11-16";

export interface TestAccount {
  email: string;
  password: string;
  token: string;
}

export function randomEmail(prefix = "e2e"): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

export function randomPassword(): string {
  return `E2e-${Math.random().toString(36).slice(2, 12)}9`;
}

/** A fresh adult account with all current consents (US-01, LEG-1). */
export async function createAccount(request: APIRequestContext, prefix = "e2e"): Promise<TestAccount> {
  const email = randomEmail(prefix);
  const password = randomPassword();
  const documents: { consentDocumentId: number }[] = await (
    await request.get(`${API}/api/v1/consent-documents`)
  ).json();
  const registered = await request.post(`${API}/api/v1/auth/register`, {
    data: {
      email,
      password,
      adultConfirmed: true,
      consentDocumentIds: documents.map((d) => d.consentDocumentId),
    },
  });
  expect(registered.status(), await registered.text()).toBe(201);
  return { email, password, token: await login(request, email, password) };
}

export async function login(request: APIRequestContext, email: string, password: string): Promise<string> {
  const response = await request.post(`${API}/api/v1/auth/login`, { data: { email, password } });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()).accessToken;
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Calls the API (as the token's owner, or anonymously) and returns status and parsed body without asserting. */
export async function send(
  request: APIRequestContext,
  token: string | null,
  method: Method,
  path: string,
  data?: unknown,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<{ status: number; body: any }> {
  const response = await request.fetch(`${API}/api/v1${path}`, {
    method,
    data,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const text = await response.text();
  return { status: response.status(), body: text ? JSON.parse(text) : null };
}

/** Calls the API as the account and asserts the status. */
export async function call(
  request: APIRequestContext,
  account: TestAccount,
  method: Method,
  path: string,
  expected: number,
  data?: unknown,
) {
  const { status, body } = await send(request, account.token, method, path, data);
  expect(status, `${method} ${path}: ${JSON.stringify(body)}`).toBe(expected);
  return body;
}

/** Signs in through the login form (US-01) and waits until the signed-in layout is shown. */
export async function signIn(page: Page, account: Pick<TestAccount, "email" | "password">) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

export const PROFILE = {
  goal: "MAINTAIN_WEIGHT",
  energyTargetKcal: 1900,
  proteinTargetG: 100,
  fatTargetG: 65,
  carbsTargetG: 230,
  foodExclusions: [] as string[],
};

export async function saveProfile(request: APIRequestContext, account: TestAccount, overrides = {}) {
  return call(request, account, "PUT", "/me/profile", 200, { ...PROFILE, ...overrides });
}

export interface Catalogue {
  meal: (name: string) => number;
  exercise: (name: string) => number;
}

/** Fixed reference catalogue (V10), looked up by name. */
export async function catalogue(request: APIRequestContext, account: TestAccount): Promise<Catalogue> {
  const meals: { mealId: number; name: string }[] = await call(request, account, "GET", "/meals?limit=100", 200);
  const exercises: { exerciseId: number; name: string }[] = await call(request, account, "GET", "/exercises", 200);
  function find<T extends { name: string }>(list: T[], name: string): T {
    const found = list.find((x) => x.name === name);
    expect(found, `catalogue entry "${name}"`).toBeTruthy();
    return found!;
  }
  return {
    meal: (name) => find(meals, name).mealId,
    exercise: (name) => find(exercises, name).exerciseId,
  };
}

export interface PlanItem {
  itemKey: string;
  itemType: "MEAL" | "WORKOUT";
  mealSlot: string | null;
  status: string;
  plannedKcal: number | null;
  plannedTime: string | null;
  durationMin: number | null;
  meal: { mealId: number; name: string } | null;
  exercise: { exerciseId: number; name: string } | null;
}

export interface Plan {
  planId: string;
  date: string;
  activeVersion: number;
  changeReason: string;
  recoveryRequired: boolean;
  items: PlanItem[];
}

export const slot = (plan: Plan, mealSlot: string) => plan.items.find((i) => i.mealSlot === mealSlot)!;
export const workout = (plan: Plan) => plan.items.find((i) => i.itemType === "WORKOUT")!;

/** The UC-01 day: breakfast, lunch, salmon dinner and a 30-minute run at 18:00. */
export async function uc01Plan(request: APIRequestContext, account: TestAccount, date: string): Promise<Plan> {
  const c = await catalogue(request, account);
  return call(request, account, "POST", "/plans", 201, {
    date,
    items: [
      { itemType: "MEAL", mealSlot: "BREAKFAST", plannedTime: "08:00", mealId: c.meal("Oatmeal with banana") },
      { itemType: "MEAL", mealSlot: "LUNCH", plannedTime: "13:00", mealId: c.meal("Chicken rice bowl") },
      { itemType: "MEAL", mealSlot: "DINNER", plannedTime: "19:30", mealId: c.meal("Salmon with potatoes") },
      { itemType: "WORKOUT", plannedTime: "18:00", exerciseId: c.exercise("Running, 10 km/h"), durationMin: 30 },
    ],
  });
}

/**
 * UC-01 deviations (US-15): lunch confirmed with +250 kcal, the run skipped, then 40 minutes, no equipment and fish
 * unavailable for the rest of the day. Returns the plan after the deviations.
 */
export async function uc01Deviate(request: APIRequestContext, account: TestAccount, plan: Plan): Promise<Plan> {
  const lunch = slot(plan, "LUNCH");
  const run = workout(plan);
  await call(request, account, "POST", "/food-entries", 201, {
    date: plan.date,
    mealSlot: "LUNCH",
    inputSource: "MANUAL",
    foodName: "Office pizza",
    portionG: 300,
    kcal: Math.round((lunch.plannedKcal! + 250) * 10) / 10,
    proteinG: 32,
    fatG: 38,
    carbsG: 110,
    planItemKey: lunch.itemKey,
  });
  await call(request, account, "POST", `/plans/${plan.planId}/items/${lunch.itemKey}/status`, 200, {
    status: "COMPLETED",
  });
  await call(request, account, "POST", "/activity-entries", 201, {
    date: plan.date,
    exerciseId: run.exercise!.exerciseId,
    status: "SKIPPED",
    durationMin: null,
    planItemKey: run.itemKey,
  });
  await call(request, account, "PUT", `/constraints/${plan.date}`, 200, {
    availableTimeMin: 40,
    availableEquipment: [],
    availableIngredients: [],
    excludedIngredients: ["FISH"],
  });
  return call(request, account, "GET", `/plans/${plan.planId}`, 200);
}

/** A day with the UC-01 deviation, ready for a recovery proposal. */
export async function uc01Day(request: APIRequestContext, account: TestAccount, date: string): Promise<Plan> {
  await saveProfile(request, account);
  return uc01Deviate(request, account, await uc01Plan(request, account, date));
}

export interface ExportedVersion {
  version: number;
  reason: string;
  items: { item_key: string; status: string; meal_id: number | null; planned_kcal: number | null }[];
}

/** Stored plan versions and decisions of a day (LEG-4 export): history is never rewritten. */
export async function exportedPlan(request: APIRequestContext, account: TestAccount, date: string) {
  const data = await call(request, account, "GET", "/me/export", 200);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const plan = (data.plans as any[]).find((p) => p.date === date);
  expect(plan, `exported plan of ${date}`).toBeTruthy();
  return plan as { activeVersion: number; versions: ExportedVersion[]; decisions: { decision: string }[] };
}
