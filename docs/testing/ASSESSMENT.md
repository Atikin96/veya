# Assessment matrix — AUTOMATED TESTS (Stage 3)

Verified 2026-11-23 with `cd backend; .\mvnw.cmd clean verify` → **264 tests, 0 failures, 0 errors, 0 skipped,
BUILD SUCCESS, all coverage checks met**. Details: [`README.md`](README.md).

> **Downloadable evidence (preserved 2026-12-09):** the CI artifacts of run 45391042348 had a 14-day retention and were
> deleted by GitHub. Permanent copies are in the GitHub Release
> [**Automated Tests evidence**](https://github.com/Atikin96/veya/releases/tag/assessed-main-2026-12-03) (no sign-in
> needed): [test reports](https://github.com/Atikin96/veya/releases/download/assessed-main-2026-12-03/ci-run-45391042348-attempt2-RERUN-2026-12-09-test-reports.zip),
> [JaCoCo coverage report](https://github.com/Atikin96/veya/releases/download/assessed-main-2026-12-03/ci-run-45391042348-attempt2-RERUN-2026-12-09-jacoco-coverage-report.zip),
> [original job logs of 2026-11-24](https://github.com/Atikin96/veya/releases/download/assessed-main-2026-12-03/ci-run-45391042348-attempt1-ORIGINAL-2026-11-24-job-logs.zip).
> The reports are **regenerated**, not the original files: they come from *attempt 2* of the same run (GitHub "Re-run
> all jobs" on 2026-12-09, same commit `97c2ae3`, same workflow), which reproduced exactly the original results (264
> tests, 0 failures/errors/skipped; 95.0 % / 82.8 % overall, 95.2 % / 86.0 % business logic). Provenance:
> [`EVIDENCE-PROVENANCE.md`](https://github.com/Atikin96/veya/releases/download/assessed-main-2026-12-03/EVIDENCE-PROVENANCE.md).

## Minimum requirements

| # | Requirement | Status | Evidence | Verification | Actual result | Remaining |
|---|---|---|---|---|---|---|
| 1 | Well-structured, documented test setup | PASS | `docs/testing/README.md`; packages `com.veya.api`, `com.veya.db`, unit tests next to the code | — | — | — |
| 2 | ≥ 70 % measured coverage | PASS | JaCoCo report `backend/target/site/jacoco/` | `verify` | overall **95.0 % lines / 82.8 % branches**; business logic **95.2 % / 86.0 %** | — |
| 3 | Unit tests of core business logic (normal, boundary, invalid, failure; FIRST) | PASS | 73 tests in 11 classes (`@Tag("unit")`) | `.\mvnw.cmd test -Dgroups=unit -Djacoco.skip=true` | 73 passed, no Spring/DB | — |
| 4a | Integration: REST endpoints | PASS | 45 tests in `com.veya.api` (real HTTP, schema-validated) | `verify` | all pass | — |
| 4b | Integration: PostgreSQL | PASS | 136 tests in `com.veya.db` + all API tests (Testcontainers PostgreSQL 17, real roles, no H2) | `verify` | all pass | — |
| 4c | Integration: authentication and authorization | PASS | `IdentityApiTests` (401 variants), 403/404 in all module tests, `RolePrivilegeTests` (DB roles) | `verify` | all pass | — |
| 4d | Integration: application configuration | PASS | `VeyaApplicationTests`, `HealthEndpointTests`, `SystemApiTests` (CORS, api-docs), `IdentityUnitTest` (secret validation) | `verify` | all pass | — |
| 4e | Integration: transaction consistency | PASS | `RecoveryApiTests.acceptIsAtomic`, `concurrentDecisions`, `RecoveryDecisionTests`, rejected requests leave no rows | `verify` | rollback and serialization verified | — |
| 5 | UI tests (if a frontend exists) | NOT APPLICABLE | `frontend/` contains only a README — no UI exists in this repository | — | — | add with the React client |
| 6 | All automated tests in GitHub Actions | PASS | [`.github/workflows/backend.yml`](https://github.com/Atikin96/veya/blob/97c2ae33d9e1c2401f6bc76c494e11419412ca69/.github/workflows/backend.yml) at the tested commit (Stage 3; replaced by [`ci.yml`](../../.github/workflows/ci.yml) on 2026-12-03) jobs `contract`, `build`, `image` | [CI run 45391042348](https://github.com/Atikin96/veya/actions/runs/45391042348) (commit `97c2ae3`; attempt 1 = original 2026-11-24, attempt 2 = re-run 2026-12-09) | all 3 jobs green in both attempts; `test-reports`: 264 tests, 0 failures/errors/skipped ([preserved copy](https://github.com/Atikin96/veya/releases/download/assessed-main-2026-12-03/ci-run-45391042348-attempt2-RERUN-2026-12-09-test-reports.zip)) | — |
| 7 | Testing strategy documentation | PASS | [`README.md`](README.md) §1–§8 | — | — | — |
| 8 | Consistent naming and organization | PASS | unit `*Test` + `@Tag("unit")`, integration `*Tests`; `@DisplayName` with story ids | — | — | — |

## Maximum requirements

| Requirement | Status | Evidence / result |
|---|---|---|
| Thorough unit, integration and end-to-end testing | PASS | 73 / 191 / smoke E2E (35 HTTP checks + DB row checks against containers) |
| Authorization and input-validation coverage | PASS | 401/403/404 for every owned resource type; boundaries and invalid formats |
| Fixtures and mocks for external providers | PASS | `Fixtures`, `PlanFixtures`; Mockito; `StubFoodProvider` (OK/500/timeout) |
| Database migration tests | PASS | `CleanEnvironmentSeedTests` (fresh container: roles → V1–V10 → seed), `VeyaApplicationTests.flywayAppliedAllMigrationsAsOwner` |
| Concurrency tests | PASS | `RecoveryApiTests.concurrentDecisions` (4 parallel ACCEPTs → exactly one 200, one new version) |
| OpenAPI contract tests | PASS | schema validation of every API response; `OpenApiContractTests`; `check_contract.py` in CI |
| Property-based / mutation testing | NOT IMPLEMENTED | replaced by parameterized boundary tests; PIT/jqwik not added within the deadline |
| CI quality gates | PASS | coverage gate, `-Xlint -Werror`, contract check, OSV check, docs diff |
| Coverage artifacts | PASS | [CI run](https://github.com/Atikin96/veya/actions/runs/45391042348): `jacoco-coverage-report` (HTML/XML/CSV: 95.0 % lines, 82.8 % branches) and `test-reports`; preserved in the [Release](https://github.com/Atikin96/veya/releases/tag/assessed-main-2026-12-03) ([JaCoCo](https://github.com/Atikin96/veya/releases/download/assessed-main-2026-12-03/ci-run-45391042348-attempt2-RERUN-2026-12-09-jacoco-coverage-report.zip), [test reports](https://github.com/Atikin96/veya/releases/download/assessed-main-2026-12-03/ci-run-45391042348-attempt2-RERUN-2026-12-09-test-reports.zip); regenerated by the re-run of 2026-12-09) |
| Static analysis | PARTIAL | javac lint as errors; no SpotBugs/Sonar |
| Realistic performance tests | NOT IMPLEMENTED | NFR-01/02 not measured under load; the engine is bounded (≤ 100 candidates, ≤ 50 000 combinations) |
| Defects found by tests explained | PASS | [`README.md` §7](README.md#7-defects-found-by-the-tests-and-fixed) — 8 real defects with fixes |
