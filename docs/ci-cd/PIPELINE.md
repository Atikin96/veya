# VEYA — CI pipeline reference

Workflow file: [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) (name **CI**).
Related workflows: [`deploy.yml`](../../.github/workflows/deploy.yml) (production CD, see [DEPLOYMENT.md](DEPLOYMENT.md)),
[`codeql.yml`](../../.github/workflows/codeql.yml) (security analysis), [`dependabot.yml`](../../.github/dependabot.yml)
(dependency update PRs).

## 1. Diagram

```mermaid
flowchart LR
    subgraph S1["Stage 1 · Code checks (parallel)"]
        A1["code-checks<br/>Spotless · Checkstyle · PMD<br/>javac -Werror · SpotBugs<br/>hadolint · shellcheck · actionlint"]
        A2["security<br/>gitleaks (full history)<br/>OSV dependencies<br/>PR dependency review"]
        A3["contract<br/>OpenAPI 3.1 + Postman<br/>generated docs up to date"]
        A4["frontend<br/>generated API types · ESLint<br/>tsc · Vitest · vite build"]
    end
    subgraph S2["Stage 2 · Build"]
        B["build<br/>mvnw package<br/>➜ backend-jar"]
    end
    subgraph S3["Stage 3 · Tests (parallel)"]
        C1["unit-tests<br/>73 tests, no Spring/DB<br/>➜ unit-test-reports"]
        C2["integration-tests<br/>264 tests, Testcontainers PostgreSQL 17<br/>JaCoCo gate<br/>➜ test-reports, jacoco-coverage-report"]
    end
    subgraph S4["Stage 4 · Artifact"]
        D["docker-image<br/>multi-stage build · inspect · Trivy<br/>➜ docker-image, image-scan-report"]
    end
    subgraph S5["Stage 5 · Deployment (staging) and browser E2E (parallel)"]
        E["staging-deploy<br/>deploy.sh → Compose: PostgreSQL + API + Caddy HTTPS<br/>checks · smoke test · rollback drill"]
        E2["e2e<br/>Compose: PostgreSQL + API · vite preview<br/>Playwright (Chromium) · NFR-01/02 benchmark<br/>➜ e2e-reports"]
    end
    subgraph S6["Stage 6 · Release (main only)"]
        F["release-image<br/>➜ ghcr.io/atikin96/veya-api:sha-&lt;commit&gt;, :main"]
    end
    A1 & A2 & A3 & A4 --> B --> C1 & C2 --> D --> E & E2 --> F
    F -. "manual: Deploy to production" .-> P["deploy.yml<br/>gate → AWS EC2 → public verification"]
```

Each arrow is a `needs:` dependency: a job starts only if every job before it succeeded. A failure anywhere stops the
pipeline, marks the commit/PR red and — because production deployment only accepts revisions with a green CI run —
blocks deployment.

## 2. Triggers

| Trigger | When | What runs |
|---|---|---|
| `push` (any branch) | every pushed commit | stages 1–5; stage 6 (release) only on `main` |
| `pull_request` | PR opened/updated (any target) | stages 1–5, plus *Dependency review* |
| `workflow_dispatch` | Actions → CI → *Run workflow* | stages 1–5 on the chosen branch |

**Concurrency:** group `ci-<ref>`. A newer push to the same branch/PR cancels the older run; runs on `main` are never
cancelled (each one may release an image).

## 3. Jobs and steps

### Stage 1 — Code checks (four jobs in parallel)

**`code-checks` — “1 · Code checks: format, lint, static analysis”**

| Step | Tool / command | Fails when |
|---|---|---|
| Formatting | `mvnw spotless:check` — palantir-java-format (120 columns), import order, unused imports, trailing whitespace | any file differs from the formatter output (fix: `mvnw spotless:apply`) |
| Lint | `mvnw checkstyle:check` — [`config/checkstyle/checkstyle.xml`](../../backend/config/checkstyle/checkstyle.xml) (naming, imports, braces, empty blocks, equals/hashCode, …) | any violation |
| Compiler lint + bytecode analysis | `mvnw compile spotbugs:check` — `javac -Xlint:all -Werror` and SpotBugs (effort Max, threshold Medium, [`exclude.xml`](../../backend/config/spotbugs/exclude.xml)) | compile error, compiler warning, SpotBugs finding |
| Static analysis (source, after compilation for type resolution) | `mvnw pmd:check` — PMD 7 *best practices* + *error prone* ([`config/pmd/ruleset.xml`](../../backend/config/pmd/ruleset.xml)) | any violation |
| Dockerfile lint | hadolint 2.12 | warning or error |
| Shell lint | shellcheck 0.10 on `infra/deploy/deploy.sh`, `infra/generate-env.sh` | any finding |
| Workflow lint | actionlint 1.7.7 (includes shellcheck of every `run:` block) | any finding |

Artifact: `lint-reports` (Checkstyle, PMD and SpotBugs XML reports).

The same Spotless/Checkstyle/PMD/SpotBugs checks are bound to the Maven `verify` phase, so a developer's local
`mvnw verify` enforces exactly what CI enforces.

**`security` — “1 · Security: secret scan, dependency vulnerabilities”**

| Step | Tool | Fails when |
|---|---|---|
| Secret scan | gitleaks 8.21 over the **entire Git history** (`fetch-depth: 0`), config [`.gitleaks.toml`](../../.gitleaks.toml) (default rules; only RFC 4122 UUIDs allowlisted) | any secret-like string |
| Dependency vulnerabilities | [`osv_check.py`](../../.github/scripts/osv_check.py): every runtime Maven dependency checked against the OSV database (osv.dev) | any dependency with a known vulnerability |
| Dependency review (PRs only) | `actions/dependency-review-action` | PR adds a dependency with a HIGH/CRITICAL advisory |

**`contract` — “1 · API contract: OpenAPI 3.1 + Postman”** (Stage 3 job, kept): regenerates the API docs and fails if
they differ from the committed ones, then validates the OpenAPI 3.1 document, its examples and the Postman
collection.

**`frontend` — “1 · Frontend: generated API types, lint, typecheck, unit tests, build”** (added in P1): `npm ci` from
the lockfile, regenerates `src/types/api` from `docs/api/openapi.yaml` and fails if it differs from the committed
types, then ESLint, `tsc -b`, the Vitest unit tests (API mocked) and the production `vite build`. The browser E2E
tests (Playwright) need the running API and run in stage 5 (`e2e`).

Additionally, [`codeql.yml`](../../.github/workflows/codeql.yml) runs **GitHub CodeQL** (`security-extended` queries
for Java) on pushes to `main`, on PRs and weekly; results appear under *Security → Code scanning*.

### Stage 2 — Build

**`build` — “2 · Build: compile and package”**: `mvnw package -DskipTests` builds the executable Spring Boot jar
(including the OpenAPI contract and build-info), writes `SHA256SUMS` and uploads artifact **`backend-jar`**.

### Stage 3 — Tests (two jobs in parallel)

**`unit-tests` — “3 · Unit tests (no Spring, no database)”**: `mvnw test -Dgroups=unit` — the 73 `@Tag("unit")`
tests of the business logic (recovery engine, meal planner, hard constraints, …). Fast feedback, no Docker.
Artifact: `unit-test-reports`. The step summary shows the test counts; the job fails if fewer than 50 tests ran.

**`integration-tests` — “3 · Integration tests (Testcontainers PostgreSQL 17) + coverage gate”**: `mvnw verify` runs
the **complete suite** (unit + REST API tests with responses validated against the OpenAPI schemas + database tests)
against a disposable **PostgreSQL 17 container** (Testcontainers; same role script as production, no H2). Then
JaCoCo writes the report and enforces the **coverage gate**:

| Rule (pom.xml) | Minimum | Actual (local, 2026-12-03) |
|---|---|---|
| Overall line coverage | 70 % | 95.7 % |
| Business logic (`*.domain`, `*.application`, `planning.api`) — lines | 80 % | 95.8 % |
| Business logic — branches | 70 % | 86.0 % |

Artifacts: `test-reports` (JUnit XML of all 264 tests), `jacoco-coverage-report` (HTML/XML/CSV). The job summary
contains a test and coverage table; the job fails if fewer than 250 tests ran (guards against an empty test stage).

### Stage 4 — Artifact: Docker image

**`docker-image` — “4 · Docker image: build, inspect, vulnerability scan”**

1. Builds [`backend/Dockerfile`](../../backend/Dockerfile) with BuildKit (layer cache in the GitHub Actions cache).
   Tags: `veya-api:candidate` and `ghcr.io/atikin96/veya-api:sha-<7-char commit>`; build args set the revision.
2. Inspects the image: must run as user `veya` (non-root), carry the commit in `org.opencontainers.image.revision`
   and define a `HEALTHCHECK`.
3. **Trivy** scans OS packages and Java libraries: a full report (all severities) for the artifact, and a gate that
   fails on any *fixable* HIGH/CRITICAL vulnerability.
4. Saves the image (`docker save | gzip`) as artifact **`docker-image`**; the scan report is **`image-scan-report`**.

### Stage 5 — Deployment to an ephemeral staging environment

**`staging-deploy` — “5 · CD: staging deployment (Compose + Caddy HTTPS), smoke test, rollback drill”**
(GitHub environment `staging-ci`):

1. Loads the image from stage 4 (the *same* bytes that are released later).
2. `infra/generate-env.sh` creates random secrets for this run only.
3. Deploys with **the production deployment script** `sh infra/deploy/deploy.sh veya-api:candidate --public`:
   the full public topology — PostgreSQL 17, API, Caddy reverse proxy with HTTPS (local certificate for `localhost`).
4. Post-deployment checks: readiness `UP` over HTTPS; `/actuator/info` reports exactly `$GITHUB_SHA`; HTTP → HTTPS
   redirect (308); ports 5432/5433/8080 **not** reachable on the host; container user `veya`.
5. End-to-end smoke test over HTTPS ([`smoke-test.ps1`](../../infra/smoke/smoke-test.ps1), UC-01: register → plan →
   deviation → recovery proposal → ACCEPT → new version, plus 400/401/403/404/409/422 cases).
6. **Rollback drill:** registers an account, deploys a deliberately broken image, asserts that `deploy.sh` fails,
   that the previous image runs again and is healthy, and that the account can still log in (data preserved).
7. Logs on failure; `down -v` removes the ephemeral environment (runner only — never used on production).

**`e2e` — “5 · E2E: Playwright browser suite + NFR-01/NFR-02 benchmark”** (added in P2, parallel to staging):

1. Loads the same image from stage 4; `infra/generate-env.sh` creates random secrets for this run only.
2. `docker compose -f infra/docker-compose.yml -f infra/e2e/compose.off-stub.yml --profile app up -d --no-build` with
   `VEYA_API_IMAGE=veya-api:candidate`: an isolated PostgreSQL 17 and the API, both bound to `127.0.0.1` on the runner
   (Flyway V1–V13 run on start-up), plus a deterministic Open Food Facts stub (`infra/e2e/off_stub.py`, invented
   "E2E ..." products) that the API's provider adapter is pointed at - CI never calls the public OFF service.
   `VEYA_CORS_ALLOWED_ORIGINS=http://localhost:4173` allows only the local preview server.
3. `npm ci`, `npx playwright install --with-deps chromium`, production build with `VITE_API_URL=http://localhost:8080`.
4. Waits for `/actuator/health/readiness` = `UP`, then runs the whole Playwright suite against the production build
   served by `vite preview` (`E2E_PREVIEW=1`): scenarios A–H (auth, profile/constraints, planning, diary/activity,
   recovery ACCEPT/REJECT/EDIT/409/422, dashboard, account export/deletion, authorization between users) plus axe
   accessibility and 360/768/1280 layout checks. Every test registers its own random account; **no retries**
   (`retries: 0`), `forbidOnly` — any failure fails the job and blocks the release.
5. Loads [`infra/perf/benchmark_catalogue.sql`](../../infra/perf/benchmark_catalogue.sql) into this disposable
   database (9 × the reference catalogue: 504 meals, 396 exercises, so recovery runs with the full bounded set of 100 + 100 candidates) and runs
   [`infra/perf/api_benchmark.py`](../../infra/perf/api_benchmark.py): 200 sequential recovery proposals for the UC-01
   day and 200 rounds of CRUD/summary requests on the loopback interface. The job fails when the recovery p95 exceeds
   2 s (NFR-02), a CRUD/summary p95 exceeds 500 ms (NFR-01), or proposals for identical input differ. The table is
   written to the job summary.
6. Uploads `e2e-reports` (always): Playwright HTML report, JUnit XML, and for failed tests the trace, screenshot and
   video; plus `perf-results.json`. Container logs on failure; `down -v` always removes the environment.

### Stage 6 — Release (main only)

**`release-image` — “6 · Release: push versioned image to GHCR”**: only for `push` to `main`, after both stage-5 jobs. Pushes
the verified image as `ghcr.io/atikin96/veya-api:sha-<commit>` (immutable, used by deployments) and `:main`. This is
the only job with `packages: write`.

## 4. Artifacts

| Artifact | Job | Contents | Retention |
|---|---|---|---|
| `lint-reports` | code-checks | `checkstyle-result.xml`, `pmd.xml`, `spotbugsXml.xml` | 30 days |
| `backend-jar` | build | `backend-0.1.0-SNAPSHOT.jar` (executable), `SHA256SUMS` | 30 days |
| `unit-test-reports` | unit-tests | JUnit XML + text reports of the unit tests | 30 days |
| `test-reports` | integration-tests | JUnit XML + text reports of all 264 tests | 30 days |
| `jacoco-coverage-report` | integration-tests | JaCoCo HTML (`index.html`), `jacoco.xml`, `jacoco.csv` | 30 days |
| `docker-image` | docker-image | `veya-api-image.tar.gz` (`docker load` ready) | 7 days |
| `image-scan-report` | docker-image | `trivy-image-full.txt` (all known CVEs, all severities), `trivy-image-gate.txt` (gate result) | 30 days |
| `e2e-reports` | e2e | `playwright-report/` (HTML), `test-results/junit.xml`, traces/screenshots/videos of failed tests, `perf-results.json` | 30 days |
| Container image | release-image | `ghcr.io/atikin96/veya-api:sha-<commit>`, `:main` | GHCR (permanent) |

Download: open a run → section **Artifacts** at the bottom of the summary page (GitHub sign-in required), or
`gh run download <run-id> -n jacoco-coverage-report`. Open `index.html` of the JaCoCo artifact in a browser.

## 5. Caching

| Cache | Mechanism | Key |
|---|---|---|
| Maven repository (`~/.m2`) | `actions/setup-java` `cache: maven` (every Java job) | hash of `**/pom.xml` |
| Docker layers | BuildKit `cache-from/cache-to: type=gha, scope=veya-api` | layer content; the dependency layer is reused while `pom.xml` is unchanged |
| Trivy / tool images | pulled per run (pinned versions) | — |

## 6. Security of the pipeline

* `permissions: contents: read` by default; only `release-image` gets `packages: write`, only CodeQL gets
  `security-events: write`. No long-lived registry credentials: the short-lived `GITHUB_TOKEN` is used.
* Pull requests (including forks) run with a read-only token and **no** access to deployment secrets; production
  secrets exist only in the `production` environment used by the manual `deploy.yml`.
* Tool versions are pinned (images and actions by version tag). No secret is printed; the staging secrets are random
  per run.

## 7. Running the checks locally

```powershell
cd backend
.\mvnw.cmd verify                      # everything CI stages 1-3 check for the backend (Docker needed for Testcontainers)
.\mvnw.cmd spotless:apply              # fix formatting
.\mvnw.cmd checkstyle:check pmd:check  # lint only
start target\site\jacoco\index.html    # coverage report
```
