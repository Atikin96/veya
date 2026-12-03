# Assessment matrix — CI/CD (Stage 4)

Repository: https://github.com/Atikin96/veya · Actions: https://github.com/Atikin96/veya/actions ·
verified on 2026-12-03. Status values: **PASS** (implemented and verified with the cited evidence), **PARTIAL**
(implemented, part of the verification pending — reason given), **PENDING** (needs an action outside the repository).

## Evidence runs

| # | Evidence | Run | Result |
|---|---|---|---|
| E1 | Complete pipeline on `main` (all 9 jobs: checks → build → tests → image → staging deployment → release; artifacts: backend-jar 54 MB, test-reports, unit-test-reports, jacoco-coverage-report, lint-reports, docker-image 132 MB, image-scan-report) | [run 47119600567](https://github.com/Atikin96/veya/actions/runs/47119600567) (commit `db1fc35`); earlier green run: [run 47112068795](https://github.com/Atikin96/veya/actions/runs/47112068795) (commit `02e4f50`) | ✅ success |
| E2 | Formatting violation (branch `ci-demo/format-failure`) | [run 47112645468](https://github.com/Atikin96/veya/actions/runs/47112645468) | ❌ fails at *Formatting (Spotless)*; build/tests/deploy skipped |
| E3 | Lint violation — `String` compared with `==` (branch `ci-demo/lint-failure`, 2nd commit) | [run 47116852476](https://github.com/Atikin96/veya/actions/runs/47116852476) | ❌ fails at *Lint (Checkstyle)*: `StringLiteralEquality`; later stages skipped. The 1st commit of this branch (unused `private static` field) was **not** detected — [run 47112649247](https://github.com/Atikin96/veya/actions/runs/47112649247) passed; see §6 |
| E4 | Compilation error (branch `ci-demo/compile-failure`) | [run 47112654931](https://github.com/Atikin96/veya/actions/runs/47112654931) | ❌ fails at *javac*; later stages skipped |
| E5 | Failing unit test (branch `ci-demo/test-failure`) | [run 47112661158](https://github.com/Atikin96/veya/actions/runs/47112661158) | ❌ unit + integration test jobs fail; image/deploy skipped |
| E6 | Coverage below threshold, 99 % required (branch `ci-demo/coverage-failure`) | [run 47112666310](https://github.com/Atikin96/veya/actions/runs/47112666310) | ❌ integration-tests fails at the JaCoCo gate; unit tests pass; image/deploy skipped |
| E7 | Container health-check failure during deployment (branch `ci-demo/deploy-health-failure`) | [run 47116852328](https://github.com/Atikin96/veya/actions/runs/47116852328) (deploy step failed after the health check reported *unhealthy*) · [run 47119609454](https://github.com/Atikin96/veya/actions/runs/47119609454) (same, with the reason as a public annotation: `deployment failed and there is no previous release to roll back to`) | ❌ staging deployment fails (`deploy.sh`: container unhealthy); release skipped |
| E8 | Real (unplanned) failures while building this pipeline (on `main`) | [run 47110338413](https://github.com/Atikin96/veya/actions/runs/47110338413) · [run 47111314906](https://github.com/Atikin96/veya/actions/runs/47111314906) · [run 47111506553](https://github.com/Atikin96/veya/actions/runs/47111506553) | ❌ (1) *Formatting* step failed after 1 s, before Maven printed anything (log not readable without admin sign-in; the identical step passed on a fresh Linux clone and in every later run — most likely a transient Maven download failure; this led to the error-annotation matcher), (2) invalid problem-matcher JSON, (3) PMD false positive (`UnusedPrivateMethod` for a method reference) because PMD ran before compilation — fixed by ordering PMD after `compile` |
| E9 | CodeQL (SAST) on `main` | [run 47110338649](https://github.com/Atikin96/veya/actions/runs/47110338649) | ✅ success |
| E10 | Automated PR checks (Dependabot pull requests) | https://github.com/Atikin96/veya/pulls | CI runs on every PR |
| E11 | Production deployment via `deploy.yml` | not run yet — §3 | see §3 |

The `ci-demo/*` branches contain exactly one deliberate defect each (one commit, see the commit message) and are never
merged; `main` stays green.

## 1. Minimum requirements

### A. Documentation

| # | Requirement | Implementation | File / workflow | Verification | Evidence | Status |
|---|---|---|---|---|---|---|
| A1 | Pipeline diagram: checks → build → tests → artifacts → deployment | Mermaid diagrams (overview, detailed job graph, deployment sequence, production topology) | [README.md §2](README.md#2-cicd-in-one-picture), [PIPELINE.md §1](PIPELINE.md#1-diagram), [DEPLOYMENT.md §1–2](DEPLOYMENT.md#1-environments) | rendered by GitHub | — | PASS |
| A2 | GitHub Actions described and justified | reasons, features used, alternatives | [README.md §3](README.md#3-why-github-actions) | — | — | PASS |
| A3 | Every automated stage explained | job-by-job, step-by-step tables | [PIPELINE.md §3](PIPELINE.md#3-jobs-and-steps) | — | — | PASS |
| A4 | Artifacts listed with purpose | 7 artifacts + GHCR image, retention | [PIPELINE.md §4](PIPELINE.md#4-artifacts) | present in E1 (names and sizes via the API; download needs sign-in) | E1 | PASS |
| A5 | Development, testing, production environments | comparison table + topology | [DEPLOYMENT.md §1](DEPLOYMENT.md#1-environments) | — | — | PASS |
| A6 | Triggers and deployment procedure | trigger table, step-by-step CD | [PIPELINE.md §2](PIPELINE.md#2-triggers), [DEPLOYMENT.md §2–4](DEPLOYMENT.md#2-how-a-deployment-works) | — | — | PASS |
| A7 | Secret management and security controls | secret inventory, controls | [DEPLOYMENT.md §6](DEPLOYMENT.md#6-secret-management-and-security-controls), [PIPELINE.md §6](PIPELINE.md#6-security-of-the-pipeline) | — | — | PASS |
| A8 | Troubleshooting and rollback | symptom → cause → fix table; 4 rollback paths | [DEPLOYMENT.md §5, §7](DEPLOYMENT.md#5-rollback) | rollback drill in every CI run | E1 (staging job) | PASS |
| A9 | Links to real successful and failed runs | table above | this file | — | E1–E11 | PASS |
| A10 | Traceability matrix | this file | this file | — | — | PASS |

### B. CI pipeline

| # | Requirement | Implementation | File / workflow | Verification | Evidence | Status |
|---|---|---|---|---|---|---|
| B1 | Linting / static analysis for Java | Checkstyle, PMD 7, SpotBugs, `javac -Xlint:all -Werror`; also hadolint, shellcheck, actionlint | `ci.yml` job `code-checks`; `backend/config/*`; `pom.xml` | E3, E4 fail; E1 passes; 3 real defects found and fixed (commit `6f8e29a`) | E1, E3, E4 | PASS |
| B2 | Automated formatting verification | Spotless + palantir-java-format | `ci.yml` step *Formatting*; `pom.xml` | E2 fails, E1 passes | E1, E2 | PASS |
| B3 | Dependency / security scanning | OSV (runtime deps), gitleaks (history), dependency-review (PRs), Trivy (image), CodeQL | `ci.yml` jobs `security`, `docker-image`; `codeql.yml` | all green on E1; Trivy found and the Dockerfile fixed 3 HIGH OS CVEs | E1, E9 | PASS |
| B4 | Mandatory checks fail the workflow | every tool runs with fail-on-violation; `needs:` chain | `ci.yml` | E2–E7 | E2–E7 | PASS |
| B5 | Build with Maven Wrapper | `./mvnw -B -ntp package` | job `build` | E1 | E1 | PASS |
| B6 | Dependency caching | `setup-java cache: maven`; BuildKit GHA cache | all Java jobs; `docker-image` | configured in every Java job (cache hits are shown in the job logs) | E1 | PASS |
| B7 | Fail on compilation / build errors | `-Werror`; Maven exit code | `code-checks`, `build` | E4 | E4 | PASS |
| B8 | Downloadable build artifacts | `backend-jar` (+ SHA256SUMS), `docker-image` | jobs `build`, `docker-image` | present in E1 (names and sizes via the API; download needs sign-in) | E1 | PASS |
| B9 | Unit and integration tests | job `unit-tests` (73) and `integration-tests` (264 incl. REST/DB) | `ci.yml` | E1: 264 tests run, 0 failures (unit job: 73) | E1 | PASS |
| B10 | Testcontainers / PostgreSQL tests | PostgreSQL 17 container with production roles | `integration-tests` | E1 | E1 | PASS |
| B11 | API contract validation | `contract` job (OpenAPI 3.1, examples, Postman, generated docs diff) + response schema validation in tests | `ci.yml`, `docs/api/tools` | E1 | E1 | PASS |
| B12 | JaCoCo threshold enforced | overall lines ≥ 70 %, business lines ≥ 80 %, branches ≥ 70 % | `pom.xml` `jacoco check` | E6 fails; E1: gate met | E1, E6 | PASS |
| B13 | Test reports and coverage artifacts | `test-reports`, `unit-test-reports`, `jacoco-coverage-report`, job summaries | `ci.yml` | present in E1 (names and sizes via the API; download needs sign-in) | E1 | PASS |
| B14 | Fail on test errors / coverage violations | Maven exit codes, `--min-tests` guard | `ci.yml` | E5, E6 | E5, E6 | PASS |
| B15 | Multi-stage, not one giant command | 9 jobs in 6 stages, one tool per step | `ci.yml` | job graph of E1 | E1 | PASS |

### C. Continuous delivery / deployment

| # | Requirement | Implementation | File / workflow | Verification | Evidence | Status |
|---|---|---|---|---|---|---|
| C1 | At least one real deployment mechanism | (a) automated Docker Compose deployment of every CI image to an ephemeral staging environment with the production script and topology; (b) production workflow to AWS EC2 | `ci.yml` `staging-deploy`; `deploy.yml`; `infra/deploy/deploy.sh` | E1 (staging); E11 (production) | E1, E11 | PASS |
| C2 | Build and verify before deployment | staging needs the image job, which needs all tests; production gate requires a green CI run and released image | `ci.yml`, `deploy.yml` job `gate` | E5–E7: no deployment/release after failures | E5–E7 | PASS |
| C3 | Deploy the verified image | the image tested in staging is the one released (`sha-<commit>`) and deployed | jobs `release-image`, `deploy` | E1 summary (digest) | E1 | PASS |
| C4 | Restart/update Compose services | `deploy.sh`: PostgreSQL kept, only the API recreated, proxy after health | `infra/deploy/deploy.sh` | E1 staging logs; local rehearsal (§4) | E1 | PASS |
| C5 | Post-deployment health checks | Docker health (readiness = Flyway + DB), HTTPS readiness, revision, smoke test, closed ports | `staging-deploy`; `deploy.yml` job `verify` | E1 | E1 | PASS |
| C6 | Fail on deployment / health failure | `deploy.sh` exit 1 (+ rollback) | `deploy.sh` | E7; rollback drill in E1 | E1, E7 | PASS |
| C7 | Production CD to the existing AWS EC2 | `deploy.yml` (manual, environment `production`, SSH) | `deploy.yml` | workflow linted and its script (`deploy.sh`) verified in every CI run; first production run waits for the secrets (§3) | E11 | PENDING (secrets) |

### D. Automation and artifacts

| # | Requirement | Implementation | Evidence | Status |
|---|---|---|---|---|
| D1 | CI on push and pull request | `on: push (all branches), pull_request` | E1–E7 (push), Dependabot PRs (E10) | PASS |
| D2 | Manual triggers | `workflow_dispatch` on CI, CodeQL, Deploy | Actions UI → *Run workflow* | PASS |
| D3 | Maven caching | `setup-java cache: maven` | E1 | PASS |
| D4 | Compiled artifacts retained | `backend-jar` 30 days | E1 | PASS |
| D5 | Test and coverage reports downloadable | `test-reports`, `jacoco-coverage-report` 30 days | E1 | PASS |
| D6 | Docker images built and tagged | `veya-api:candidate`, `ghcr.io/atikin96/veya-api:sha-<commit>` + `:main`, OCI revision label | E1, [GHCR package](https://github.com/Atikin96/veya/pkgs/container/veya-api) | PASS |
| D7 | Deployment only after required checks | `needs:` chain; production gate checks CI conclusion via API | E5–E7, `deploy.yml` | PASS |
| D8 | Concurrent production deployments cannot corrupt each other | `concurrency: production-deploy` (no cancel) + host `flock` in `deploy.sh` | `deploy.yml`, `deploy.sh` | PASS |

### E. Quality and error handling (verified failure behaviour)

| Failure | Expected | Verified in | Error message seen | Status |
|---|---|---|---|---|
| Compilation failure | pipeline fails | E4 | `VeyaApplication.java:[11,20] incompatible types: java.lang.String cannot be converted to int` / `COMPILATION ERROR` | PASS |
| Lint / format failure | pipeline fails | E2, E3 | `The following files had format violations: src/main/java/com/veya/VeyaApplication.java` + diff + `Run 'mvn spotless:apply'` / `VeyaApplication.java:[13,40] (coding) StringLiteralEquality: Literal Strings should be compared using equals(), not '=='` | PASS |
| Unit / integration test failure | pipeline fails | E5 | `Tests run: 264, Failures: 1` — `RecoveryEngineTest.ucOneScenario:49` (unit job: `Tests run: 73, Failures: 1`) | PASS |
| Coverage threshold violation | pipeline fails | E6 | `jacoco-maven-plugin:0.8.13:check … Coverage checks have not been met` (unit tests passed) | PASS |
| Docker startup / health-check failure | deployment fails | E7 + rollback drill (E1) | `deploy.sh`: `container is unhealthy` → `deployment failed and there is no previous release to roll back to` (exit 1); in the drill: `ROLLBACK: restoring the previous release` | PASS |
| Failed verification prevents deployment | later jobs skipped; production gate refuses | E2–E7 (release/deploy skipped) | “skipped” in the job graph | PASS |

### F. Security

| # | Requirement | Implementation | Verification | Status |
|---|---|---|---|---|
| F1 | No secrets in the repository | `.gitignore`; random per-host `.env`; gitleaks over full history in every run | E1 *security* job: “no leaks found” | PASS |
| F2 | GitHub Secrets for confidential values | environment `production` secrets `EC2_*`; `GITHUB_TOKEN` for GHCR | `deploy.yml` | PASS |
| F3 | Real static security / dependency analysis | OSV, Trivy, CodeQL, dependency review, gitleaks | E1, E9 | PASS |
| F4 | PostgreSQL / internal ports not public | no published ports in the public override; checked in staging (E1) and from the internet after deployment | E1; [`backend/DEPLOYMENT.md §5`](../backend/DEPLOYMENT.md#5-actual-public-deployment-2026-11-24) | PASS |
| F5 | No privileged Actions permissions | default `contents: read`; `packages: write` only in release; `security-events: write` only in CodeQL | workflows | PASS |
| F6 | Secret values never printed | secrets only via `env`, existence check prints names; keys on stdin | `deploy.yml` | PASS |
| F7 | No deployment credentials in untrusted PR contexts | `pull_request` (not `pull_request_target`); secrets only in environment `production` restricted to `main`; deploy only via manual dispatch on `main` | workflows | PASS |

## 2. Maximum requirements — two completed directions

### Direction 2 — Containerization and orchestration: **COMPLETED**

| Requirement | Implementation | Evidence | Status |
|---|---|---|---|
| Genuine multi-stage build | `backend/Dockerfile`: JDK 21 build stage → JRE 21 runtime; Spring Boot layered jar | E1 `docker-image` | PASS |
| Optimised, reproducible image | dependency layer cached (GHA cache), layered jar (4 layers), pinned base tags, OS security updates, ~126 MB; build arg revision | E1 summary (size), Trivy clean | PASS |
| Non-root execution | `USER veya`; asserted in CI (image and running container) | E1 | PASS |
| Compose with backend, PostgreSQL, reverse proxy | `docker-compose.yml` + `docker-compose.public.yml` (Caddy) | E1 staging, production | PASS |
| Health checks | PostgreSQL `pg_isready`, API `HEALTHCHECK` (readiness), Caddy waits for API | E1 | PASS |
| Startup dependencies | `depends_on: condition: service_healthy` (API → DB, proxy → API); `deploy.sh` waits explicitly | E1 | PASS |
| Internal networking | Compose project network; API/DB unreachable from host/internet; `api:8080`, `postgres:5432` service DNS | E1 port checks | PASS |
| Volumes and environment | named volumes `veya-postgres-data`, `veya-caddy-data`; all config via `.env`/environment; data survives redeploys (drill) | E1 rollback drill | PASS |
| CI-controlled image build and execution | jobs `docker-image` → `staging-deploy` → `release-image` | E1 | PASS |

### Direction 4 — Quality gates: **COMPLETED**

| Requirement | Implementation | Evidence | Status |
|---|---|---|---|
| Coverage > 70 % | 95.7 % lines / 82.8 % branches overall (local `mvnw verify`; the CI coverage gate on the same commit passed) | E1 `jacoco-coverage-report` | PASS |
| Enforced thresholds | JaCoCo `check` (3 rules) | E6 | PASS |
| Formatting + lint/static analysis | Spotless, Checkstyle, PMD, SpotBugs, javac `-Werror`, hadolint, shellcheck, actionlint | E2, E3, E4 | PASS |
| Dependency vulnerability checks | OSV, Trivy, dependency review, Dependabot | E1, E10 | PASS |
| Failed builds/tests block deployment | `needs:` chain; production gate | E5–E7 | PASS |
| Automated PR quality checks | full CI on `pull_request` (+ dependency review, CodeQL) | E10 | PASS |
| Branch protection / required status checks | requires repository admin settings — see §4 | — | PENDING (manual setting, §4) |
| SonarQube / SonarCloud | not added: needs an external account and token; the same categories are covered by PMD/SpotBugs/CodeQL/JaCoCo | — | NOT IMPLEMENTED (optional) |

### Direction 1 — Advanced CD (additional, partly)

| Requirement | Implementation | Evidence | Status |
|---|---|---|---|
| Health-checked automated deployment to EC2 | `deploy.yml` + `deploy.sh` | E11 | PENDING (secrets) |
| Rollback strategy | automatic rollback (drill in every CI run), redeploy of an older `sha-` image, DB backup restore | E1 | PASS |
| Versioned image releases | `ghcr.io/atikin96/veya-api:sha-<commit>` per main commit | E1, GHCR | PASS |
| Flyway during deployment | runs at API startup as `veya_owner`; readiness only after migration | E1 | PASS |
| PostgreSQL data preserved | DB never recreated; `pg_dump` before public deployments; drill proves data survives | E1 | PASS |

## 3. Production deployment status

* **Running production** (deployed manually on 2026-11-24, Stage 3): https://veya-api-demo.duckdns.org —
  `GET /actuator/health/readiness` → `200 {"status":"UP"}` (checked again 2026-12-03 13:48 UTC).
* **Automated production CD** (`deploy.yml`) is implemented and linted; its deployment logic (`deploy.sh`) runs in every
  CI run against the production topology (Compose + Caddy HTTPS) including a rollback drill, and was rehearsed on a
  local stack in exactly the production starting state (`veya-api:local` → released image).
* **Not yet executed against AWS** because the SSH credentials are not (and must not be) in the repository: the
  repository owner has to add the four `production` environment secrets
  ([DEPLOYMENT.md §3](DEPLOYMENT.md#3-one-time-setup-of-production-cd-repository-owner)). Then
  *Actions → Deploy to production → Run workflow* deploys the already released image
  `ghcr.io/atikin96/veya-api:sha-<commit>`, and the `verify` job checks the public URL, the revision and the closed ports.
  The first run switches the API from the locally built image to the released one; PostgreSQL, its volume and Caddy
  are not recreated, and a `pg_dump` is taken first.

## 4. Manual repository settings (need the repository owner)

Branch protection cannot be configured from the repository files. Required setting
(*Settings → Branches → Add branch ruleset* or *Add classic protection rule* for `main`):

* Require a pull request before merging.
* **Require status checks to pass**, add the checks:
  `1 · Code checks: format, lint, static analysis`, `1 · Security: secret scan, dependency vulnerabilities`,
  `1 · API contract: OpenAPI 3.1 + Postman`, `2 · Build: compile and package`, `3 · Unit tests (no Spring, no database)`,
  `3 · Integration tests (Testcontainers PostgreSQL 17) + coverage gate`,
  `4 · Docker image: build, inspect, vulnerability scan`,
  `5 · CD: staging deployment (Compose + Caddy HTTPS), smoke test, rollback drill`,
  `CodeQL (Java, security-extended queries)`.
* Require branches to be up to date before merging; block force pushes.

Environment `production`: deployment branches = `main`, optional required reviewer (see
[DEPLOYMENT.md §3](DEPLOYMENT.md#3-one-time-setup-of-production-cd-repository-owner)).

## 5. Local verification (2026-12-03, Windows 11, JDK 21.0.11, Docker 29.4)

| Check | Result |
|---|---|
| `mvnw clean verify` (all gates) | BUILD SUCCESS — 264 tests, 0 failures/errors/skipped; 0 Checkstyle, PMD, SpotBugs findings; formatting clean; coverage 95.7 % lines / 82.8 % branches, business logic 95.8 % / 86.0 % |
| Spotless / Checkstyle / PMD on a fresh Linux clone (`eclipse-temurin:21-jdk` container) | pass (used to diagnose E8) |
| hadolint, shellcheck, actionlint, gitleaks (history) | 0 findings |
| `docker build` + Trivy (fixable HIGH/CRITICAL) | 3 HIGH OS-package CVEs found (busybox, OpenSSL) → `apk upgrade` added → 0 |
| `deploy.sh` rehearsal on the local stack (`veya-api:local` → new image) | API recreated, PostgreSQL untouched, healthy after 13 s; `/actuator/info` shows the revision |
| `deploy.sh` with a broken image | crash loop detected after 2 s, automatic rollback, API healthy again, exit code 1 |
| `pg_dump` backup command against PostgreSQL 17 | 232 KB custom-format dump |

## 6. Known limitations (found during verification)

| Finding | Detail | Consequence |
|---|---|---|
| Unused `private static` field not reported | PMD 7.7 `UnusedPrivateField` and SpotBugs (threshold Medium) did not flag it in the `@SpringBootApplication` class ([run 47112649247](https://github.com/Atikin96/veya/actions/runs/47112649247) passed) | the lint demonstration uses a defect that the gate does catch (E3); recorded instead of hidden |
| CI artifacts and logs need a GitHub sign-in | GitHub serves artifact downloads and raw logs only to signed-in users | run summaries, job graph and error annotations are public; the examiner signs in to download reports |
| GHCR package visibility | packages published by Actions start *private* | for public browsing: Package settings → Change visibility → Public (optional; deployments authenticate with the job token) |
| Branch protection | repository setting, not code | §4 |

## 7. Five-minute demonstration

1. **Overview (1 min)** — open [docs/ci-cd/README.md](README.md): diagram, stages, why GitHub Actions.
2. **Green pipeline (1.5 min)** — open E1: job graph (6 stages, 9 jobs), summary tables (tests 264, coverage),
   *Artifacts* section (jar, test and JaCoCo reports, lint reports, image); open the `staging-deploy` job: deployment,
   HTTPS checks, smoke test, *Rollback drill passed*; `release-image`: image `sha-<commit>`.
3. **Quality gates block (1.5 min)** — Actions → filter branch `ci-demo/…`: E2 (format, annotation with the diff),
   E4 (compile error), E5 (test failure `RecoveryEngineTest.ucOneScenario:49`), E6 (coverage gate), E7 (unhealthy
   container → deployment fails); in each, later stages are *skipped* — nothing is released or deployed.
4. **CD (1 min)** — show [deploy.yml](../../.github/workflows/deploy.yml) (gate → deploy → verify, environment
   `production`, concurrency), [deploy.sh](../../infra/deploy/deploy.sh) (backup, health wait, rollback) and the live
   API https://veya-api-demo.duckdns.org/actuator/health/readiness; mention secrets in the `production` environment only.
