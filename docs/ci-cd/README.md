# VEYA — CI/CD (Stage 4)

This folder documents how every change to VEYA is automatically checked, built, tested, packaged, deployed and
released. It is written for a reader who has never worked with the project.

| Document | Contents |
|---|---|
| **README.md** (this file) | overview, why GitHub Actions, the pipeline in one picture, how to run and inspect it, evidence |
| [PIPELINE.md](PIPELINE.md) | every workflow, job and step; quality gates; artifacts and retention; caching |
| [DEPLOYMENT.md](DEPLOYMENT.md) | environments (dev/test/prod), CD procedure, secrets, rollback, troubleshooting |
| [ASSESSMENT.md](ASSESSMENT.md) | requirement matrices (minimum and maximum) with evidence links and status |

## 1. What VEYA is (one paragraph)

VEYA is a diploma project: a REST API (Java 21, Spring Boot 4.1, PostgreSQL 17 with Flyway) for meal and activity
planning with **Dynamic Plan Recovery**. It runs as Docker containers (PostgreSQL, API, Caddy HTTPS proxy) on an AWS
EC2 host at **https://veya-api-demo.duckdns.org**. The automated test suite has 264 tests (unit, REST, database,
contract) that run against a real PostgreSQL container.

## 2. CI/CD in one picture

```mermaid
flowchart LR
    dev(["git push / pull request"]) --> S1
    subgraph CI ["CI — .github/workflows/ci.yml (automatic)"]
        S1["1 · Code checks<br/>format · lint · static analysis<br/>secrets · dependencies · API contract"]
        S2["2 · Build<br/>Maven Wrapper package<br/>➜ jar artifact"]
        S3["3 · Tests<br/>unit · integration (PostgreSQL 17)<br/>coverage gate ≥ 70 %<br/>➜ test + coverage reports"]
        S4["4 · Artifact<br/>Docker image<br/>Trivy scan ➜ image artifact"]
        S5["5 · Staging deployment<br/>Compose + HTTPS on the runner<br/>smoke test · rollback drill"]
        S6["6 · Release (main)<br/>➜ GHCR image sha-&lt;commit&gt;"]
        S1 --> S2 --> S3 --> S4 --> S5 --> S6
    end
    S6 --> M{{"manual approval:<br/>Run workflow"}}
    subgraph CD ["CD — .github/workflows/deploy.yml (manual)"]
        G["gate<br/>on main? CI green? image released?"] --> D["deploy to AWS EC2<br/>health check · auto-rollback"] --> V["verify from the internet<br/>HTTPS · revision · closed ports"]
    end
    M --> G
```

Code checks → Build → Tests → Artifacts → Deployment: each stage starts only when the previous one is green. A red
stage stops everything after it; production accepts only revisions with a fully green CI run.

## 3. Why GitHub Actions

* The code already lives on GitHub; Actions needs no extra server, account or licence and is free for public
  repositories (Linux runners with Docker preinstalled — required for Testcontainers and image builds).
* Pipelines are code (`.github/workflows/*.yml`), versioned and reviewed with the application.
* Built-in features used here: job dependencies (`needs`), Maven and Docker layer **caching**, **artifacts**,
  **environments** with protected secrets (`production`), **concurrency** groups, step summaries/annotations,
  GitHub Container Registry (GHCR) with the short-lived `GITHUB_TOKEN`, CodeQL code scanning, Dependabot.
* Alternatives considered: GitLab CI / Jenkins would need migrating the repository or hosting a CI server;
  CircleCI/Travis add another vendor without a feature VEYA needs.

## 4. Workflows

| Workflow | Trigger | Purpose |
|---|---|---|
| [`ci.yml`](../../.github/workflows/ci.yml) — **CI** | push (all branches), pull request, manual | stages 1–6 above |
| [`deploy.yml`](../../.github/workflows/deploy.yml) — **Deploy to production** | manual (`workflow_dispatch`, `main` only) | gated deployment to AWS EC2 with rollback and public verification |
| [`codeql.yml`](../../.github/workflows/codeql.yml) — **CodeQL** | push to `main`, PR, weekly, manual | static application security testing (SAST) |
| [`dependabot.yml`](../../.github/dependabot.yml) | weekly | dependency update PRs (Maven, Actions, Docker), each checked by CI |

## 5. Quality gates (what makes the pipeline fail)

| Gate | Tool | Threshold |
|---|---|---|
| Formatting | Spotless + palantir-java-format | no difference to the formatter output |
| Lint | Checkstyle (project rules), `javac -Xlint:all -Werror`, hadolint, shellcheck, actionlint | 0 violations / warnings |
| Static analysis | PMD 7 (best practices, error prone), SpotBugs (effort max) | 0 findings (documented exclusions) |
| Security | gitleaks (whole history), OSV (dependencies), dependency review (PRs), Trivy (image), CodeQL | 0 secrets; 0 known-vulnerable runtime dependencies; 0 fixable HIGH/CRITICAL image CVEs |
| API contract | OpenAPI 3.1 validator + generated docs diff + Postman check | valid and up to date |
| Tests | JUnit 5 + Testcontainers PostgreSQL 17 | 0 failures; ≥ 250 tests executed |
| Coverage | JaCoCo | overall lines ≥ 70 %; business logic lines ≥ 80 %, branches ≥ 70 % |
| Image | inspection + Trivy | non-root user, health check, revision label |
| Deployment | `deploy.sh` + checks | API healthy within 300 s, HTTPS readiness, correct revision, internal ports closed, smoke test passed |

## 6. How to use it

**Run CI:** push any branch or open a pull request; or *Actions → CI → Run workflow*.
**Inspect results:** *Actions → CI → a run*. The summary page shows the job graph, the test/coverage tables
(job summaries), failure annotations and, at the bottom, the downloadable **artifacts** (`test-reports`,
`jacoco-coverage-report`, `lint-reports`, `backend-jar`, `docker-image`, …).
**Deploy:** *Actions → Deploy to production → Run workflow* (branch `main`; optional revision for a rollback).
One-time secret setup: [DEPLOYMENT.md §3](DEPLOYMENT.md#3-one-time-setup-of-production-cd-repository-owner).
**Locally:** `cd backend; .\mvnw.cmd verify` runs the same quality gates, tests and coverage gate as CI.

## 7. Evidence

All runs: https://github.com/Atikin96/veya/actions — the exact runs used as evidence (successful pipeline, each kind
of failure, deployment) are listed with links in [ASSESSMENT.md](ASSESSMENT.md#evidence-runs).
