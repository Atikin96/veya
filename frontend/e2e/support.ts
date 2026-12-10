import { expect, type APIRequestContext, type Page } from "@playwright/test";

/** The real VEYA API the dev server talks to (docker compose --profile app, or ./mvnw spring-boot:run). */
export const API = process.env.VEYA_API_URL ?? "http://localhost:8080";

/** Local calendar date, as the client sends it (never the UTC date). */
export function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export interface TestAccount {
  email: string;
  password: string;
  token: string;
}

/** A fresh adult account with both consents (US-01, LEG-1); random e-mail, password used only by this run. */
export async function createAccount(request: APIRequestContext): Promise<TestAccount> {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = `E2e-${Math.random().toString(36).slice(2, 12)}`;
  const registered = await request.post(`${API}/api/v1/auth/register`, {
    data: { email, password, adultConfirmed: true, consentDocumentIds: [1, 2] },
  });
  expect(registered.status()).toBe(201);
  const login = await request.post(`${API}/api/v1/auth/login`, { data: { email, password } });
  expect(login.status()).toBe(200);
  return { email, password, token: (await login.json()).accessToken };
}

/** Calls the API as the account and asserts the status. */
export async function call(
  request: APIRequestContext,
  account: TestAccount,
  method: "GET" | "POST" | "PUT",
  path: string,
  expected: number,
  data?: unknown,
) {
  const response = await request.fetch(`${API}/api/v1${path}`, {
    method,
    data,
    headers: { Authorization: `Bearer ${account.token}` },
  });
  expect(response.status(), `${method} ${path}: ${await response.text()}`).toBe(expected);
  return response.status() === 204 ? null : response.json();
}

/** Signs in through the login form (US-04). */
export async function signIn(page: Page, account: TestAccount) {
  await page.goto("/");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
