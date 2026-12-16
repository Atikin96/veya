# VEYA Frontend — Personal Nutrition and Fitness Planner

VEYA is a web application designed to help users plan their daily nutrition and physical activity, track their progress, and adapt their plans to everyday changes.

The application focuses on making personal planning more flexible. Instead of requiring users to follow a strict daily schedule, VEYA aims to help them adjust the remaining part of their day when unexpected situations occur.

## Main Features

- **Daily Dashboard** — an overview of daily nutrition, calorie intake, macronutrients, planned meals, and activity.
- **Nutrition Tracking** — a dedicated space for managing meals and monitoring daily calorie and macronutrient intake.
- **Workout Planning** — an interface for viewing and managing physical activity.
- **History and Progress** — a space for reviewing nutrition and activity history.
- **Profile and Settings** — user profile and personal preferences.
- **Adaptive Plan Recovery** — a key feature designed to suggest adjustments to the remaining daily plan when the original plan changes.

## Adaptive Plan Recovery

One of VEYA's main concepts is Adaptive Plan Recovery.

When a user deviates from their original plan — for example, consumes more calories than expected, skips a workout, or needs to replace a meal — the application can suggest adjustments for the rest of the day.

The goal is to preserve already recorded activities and meals while helping the user create a more realistic updated plan.

Users can review proposed changes and decide whether to accept, edit, or decline them.

## Technology Stack

### Frontend

- React
- TypeScript
- Vite
- React Router
- Axios
- CSS
- Lucide React

### Testing

- Vitest
- React Testing Library
- Playwright

## Project Architecture

The frontend follows a component-based architecture and is organized into pages, reusable components, layout components, services, hooks, data, and TypeScript types.

## Project Structure

```text
frontend/
├── e2e/                  Playwright browser tests against the running API
├── src/
│   ├── api/              Axios client, one module per API area, error model, token session (sessionStorage)
│   ├── auth/             AuthContext and the route guard (the password is never stored)
│   ├── components/       Layout (header, sidebar) and shared components
│   ├── pages/            One folder per screen, with its CSS and Vitest tests
│   ├── test/             Test setup and fixtures
│   ├── types/api/        Types generated from ../docs/api/openapi.yaml (do not edit)
│   └── utils/            Dates and labels
├── docs/api/             Archived copy of the 2026-11-22 contract (see docs/api/ARCHIVED.md)
├── package.json
└── vite.config.ts
```

## Getting Started

### Prerequisites

- Node.js
- npm

### Installation

From the root directory of the VEYA repository:

```bash
cd frontend
npm install
```

### Development

Start the development server:

```bash
npm run dev
```

The application will be available at the local URL provided by Vite, by default `http://localhost:5173`.

### Build

```bash
npm run build
```

### Tests

```bash
npm run lint            # ESLint
npm run typecheck       # tsc -b
npm run test:run        # Vitest unit tests (API mocked)
npm run generate:api    # regenerate src/types/api from ../docs/api/openapi.yaml
```

Browser E2E tests (Playwright) drive the real backend: start the API first
(`docker compose -f infra/docker-compose.yml --profile app up -d` from the repository root), then

```bash
npx playwright install chromium   # once
npm run test:e2e
```

They create their own random accounts through the API, so they are independent of each other and of existing data.
`food-search.spec.ts` needs the provider stub: add `-f infra/e2e/compose.off-stub.yml` to the compose command (outside
CI the spec is skipped when the API's provider is disabled).
The browser uses `VITE_API_URL` (default `http://localhost:8080`; see `.env.example`); the tests' own API calls use
`VEYA_API_URL` (same default). Never point either at a public environment.

| Spec | Scenario | Stories |
|---|---|---|
| `auth.spec.ts` | A. registration with consents, sign-in errors, session, return to the requested page, 401 | US-01, US-30, NFR-08 |
| `profile.spec.ts` | B. profile/goal, invalid values kept in the form, daily constraints per day | US-02, US-03, NFR-13 |
| `planning.spec.ts` | C. suggestion → plan v1, meal/exercise replacement → v2/v3, item status, 409 | US-09, US-10, US-12–US-14 |
| `diary.spec.ts` | D. manual and catalogue food entries, correction, removal, totals; workout logging | US-05–US-08, US-14 |
| `food-search.spec.ts` | D. packaged products on request (OFF stub): kJ/per-serving normalization, attribution, logging; provider failure → manual entry | US-05, US-31 |
| `recovery.spec.ts` | E. ACCEPT, REJECT, EDIT, invalid edit, stale proposal 409, no solution 422 | US-15–US-19, NFR-09/10 |
| `dashboard.spec.ts` | F. day summary equals the API, loading and error states, date changes while loading | US-20, NFR-04, NFR-13 |
| `account.spec.ts` | G. data export, account deletion (old token rejected), consent withdrawal | US-01, US-04, LEG-2, LEG-4 |
| `authorization.spec.ts` | H. another user's plan, proposal and diary: 403/404, nothing leaks or changes | US-30, NFR-08 |
| `accessibility.spec.ts` | axe WCAG 2.1 A/AA on every page, no horizontal scroll at 360/768/1280, keyboard-only flows | NFR-05, NFR-06 |
| `navigation.spec.ts` | navigation smoke test | — |

`retries` is 0: a failing test is a defect to investigate, not to re-run. Traces, screenshots and videos are kept for
failed tests (`test-results/`), the HTML report is in `playwright-report/` (`npx playwright show-report`).

CI (job `5 · E2E`) runs the same suite against the production build: to reproduce that locally, allow the preview
origin in the API (`VEYA_CORS_ALLOWED_ORIGINS=http://localhost:4173` before `docker compose ... up -d`), then

```bash
VITE_API_URL=http://localhost:8080 npm run build
E2E_PREVIEW=1 npx playwright test
```

## API Documentation

The authoritative API contract is `../docs/api/openapi.yaml` (repository root). `frontend/docs/api/` holds an archived
copy of the 2026-11-22 contract and is not updated. The paths below are relative to the repository root.

- **OpenAPI Specification:** `docs/api/openapi.yaml`
- **API Endpoint Catalogue:** `docs/api/API_ENDPOINTS.md`
- **Integration Tutorial:** `docs/api/INTEGRATION_TUTORIAL.md`
- **Frontend Integration Handoff:** `docs/api/FRONTEND_HANDOFF.md`
- **Postman Collection:** `docs/api/postman/VEYA_API.postman_collection.json`
- **Postman Environment:** `docs/api/postman/VEYA_Local.postman_environment.json`

The OpenAPI specification uses OpenAPI 3.1 and is the source of truth for the API contract.

To validate the API documentation, run the following command from the frontend directory:

```bash
python docs/api/tools/check_contract.py
```

**Implementation status (2026-12-10):** all 45 operations are implemented by the backend, and every screen of this
client uses the real API (no mock data): authentication and account, profile and daily conditions, planning and
replacement, food diary and activity records, Dynamic Plan Recovery (ACCEPT / EDIT / REJECT) and the day dashboard.

## Project Status

VEYA is currently under development as part of a university diploma project.

The frontend is being developed with React and TypeScript, with a focus on responsive design, reusable UI components, and the Adaptive Plan Recovery workflow.