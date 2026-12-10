import { defineConfig, devices } from "@playwright/test";

/**
 * Browser end-to-end tests against the real VEYA API and PostgreSQL (never mocked, never production).
 *
 * - Local development: `npm run test:e2e` starts the Vite dev server on :5173; the API must already run on :8080
 *   (docker compose -f infra/docker-compose.yml --profile app up -d).
 * - CI (E2E_PREVIEW=1): the production build (`npm run build`, VITE_API_URL set) is served by `vite preview` on :4173
 *   against the API started from the release-candidate image by Docker Compose.
 *
 * Retries are deliberately disabled: an unstable test must be fixed, not hidden. Traces, screenshots and videos are
 * kept for failed tests only.
 */
const CI = Boolean(process.env.CI);
const preview = process.env.E2E_PREVIEW === "1";
const baseURL = preview ? "http://localhost:4173" : "http://localhost:5173";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: CI,
  retries: 0,
  workers: CI ? 2 : undefined,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: CI
    ? [["list"], ["github"], ["html", { open: "never" }], ["junit", { outputFile: "test-results/junit.xml" }]]
    : [["list"], ["html", { open: "never" }]],

  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],

  webServer: {
    command: preview
      ? "npm run preview -- --host localhost --port 4173 --strictPort"
      : "npm run dev -- --host localhost --port 5173 --strictPort",
    url: baseURL,
    reuseExistingServer: !CI,
    timeout: 60_000,
  },
});
