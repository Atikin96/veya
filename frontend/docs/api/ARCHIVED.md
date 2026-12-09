# Archived copy — not the authoritative API contract

The files in this directory are Hanna Ivanova's submitted copy of the VEYA API documentation (contract version of
2026-11-22, commit `ad4acfb`, when every business operation was still `PLANNED`). They are kept unchanged as part of her
assessed work (tag `assessed-frontend-2026-12-03`).

The authoritative contract of the integrated application is [`docs/api/openapi.yaml`](../../../docs/api/openapi.yaml)
(with `API_ENDPOINTS.md`, `FRONTEND_HANDOFF.md` and the Postman collection in [`docs/api/`](../../../docs/api/)).
The frontend types `src/types/api/veya-api.d.ts` are generated from it with `npm run generate:api`; do not edit them by
hand and do not regenerate them from this archived copy.
