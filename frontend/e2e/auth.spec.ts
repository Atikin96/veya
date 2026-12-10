import { test, expect } from "@playwright/test";
import { API, createAccount, randomEmail, randomPassword, send, signIn } from "./support";

/** A. Registration and authentication (US-01, US-30, LEG-1, NFR-08) through the real UI and API. */

test.describe("registration and authentication", () => {
  test("US-01: registering with both consents signs the user in and asks for the profile", async ({ page, request }) => {
    const email = randomEmail("register");
    const password = randomPassword();

    await page.goto("/register");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password").fill(password);
    await page.getByLabel("I am 18 or older.").check();
    await page.getByLabel(/I have read the privacy notice/).check();
    await page.getByLabel(/I give separate, explicit consent/).check();
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/settings\?tab=profile&welcome=1/);
    await expect(page.getByRole("status").filter({ hasText: "Your account has been created." })).toBeVisible();
    await expect(page.locator(".header-account")).toHaveText(email);

    // persisted: the same credentials work against the API, with both consents recorded (LEG-1)
    const login = await request.post(`${API}/api/v1/auth/login`, { data: { email, password } });
    expect(login.status()).toBe(200);
    const token = (await login.json()).accessToken;
    const consents = await send(request, token, "GET", "/me/consents");
    expect(consents.status).toBe(200);
    expect(consents.body.filter((c: { withdrawnAt: string | null }) => c.withdrawnAt === null)).toHaveLength(2);
  });

  test("US-01: registration without the health-data consent is refused and creates no account", async ({
    page,
    request,
  }) => {
    const email = randomEmail("noconsent");
    const password = randomPassword();

    await page.goto("/register");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password").fill(password);
    await page.getByLabel("I am 18 or older.").check();
    await page.getByLabel(/I have read the privacy notice/).check();
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/register$/);
    await expect(
      page.getByText("Please accept the privacy notice and the health data consent to use VEYA."),
    ).toBeVisible();
    const login = await request.post(`${API}/api/v1/auth/login`, { data: { email, password } });
    expect(login.status()).toBe(401);
  });

  test("US-01: wrong credentials show one generic message and keep the user signed out", async ({ page, request }) => {
    const account = await createAccount(request);

    await page.goto("/login");
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(`${account.password}-wrong`);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Incorrect email or password.");

    // an unknown e-mail gets exactly the same message (no account enumeration)
    await page.getByLabel("Email").fill(randomEmail("unknown"));
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Incorrect email or password.");
    await expect(page).toHaveURL(/\/login$/);
    // the entered e-mail is kept after the failure (NFR-13)
    await expect(page.getByLabel("Email")).not.toHaveValue("");
  });

  test("US-30: the session survives a reload, stores only the token, and sign-out ends it", async ({
    page,
    request,
  }) => {
    const account = await createAccount(request);
    await signIn(page, account);

    await page.reload();
    await expect(page.locator(".header-account")).toHaveText(account.email);

    const storage = await page.evaluate(() => ({
      local: JSON.stringify({ ...localStorage }),
      session: JSON.stringify({ ...sessionStorage }),
    }));
    expect(storage.local).not.toContain(account.password);
    expect(storage.local).not.toContain("eyJ"); // no JWT in localStorage
    expect(storage.session).not.toContain(account.password);
    expect(storage.session).toContain("veya.session.v1");

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    expect(await page.evaluate(() => sessionStorage.getItem("veya.session.v1"))).toBeNull();
    await page.goto("/plan");
    await expect(page).toHaveURL(/\/login/);
  });

  test("US-30: protected pages need a session and return to the requested page after sign-in", async ({
    page,
    request,
  }) => {
    const account = await createAccount(request);

    await page.goto("/history");
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(account.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/history$/);
    await expect(page.getByRole("heading", { name: "Day review" })).toBeVisible();
  });

  test("NFR-08: the API rejects requests without a valid token with 401", async ({ request }) => {
    for (const path of ["/me", "/me/profile", "/plans?date=2026-11-16", "/food-entries?date=2026-11-16"]) {
      expect((await send(request, null, "GET", path)).status, path).toBe(401);
      const forged = await send(request, "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.invalid", "GET", path);
      expect(forged.status, path).toBe(401);
      expect(forged.body.code).toBe("AUTHENTICATION_REQUIRED");
    }
  });

  test("an expired or revoked session in the browser sends the user back to sign-in", async ({ page, request }) => {
    const account = await createAccount(request);
    await signIn(page, account);

    // replace the stored token with an invalid one: the next API call gets 401 and the session is cleared
    await page.evaluate(() => {
      const raw = sessionStorage.getItem("veya.session.v1")!;
      const value = JSON.parse(raw);
      sessionStorage.setItem("veya.session.v1", JSON.stringify({ ...value, accessToken: "invalid.token.value" }));
    });
    await page.goto("/history");
    await expect(page).toHaveURL(/\/login/);
  });
});
