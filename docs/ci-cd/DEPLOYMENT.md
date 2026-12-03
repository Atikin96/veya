# VEYA — Continuous delivery, environments, secrets, rollback

Workflow: [`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml) (**Deploy to production**).
Deployment script (used by CI staging *and* production): [`infra/deploy/deploy.sh`](../../infra/deploy/deploy.sh).

## 1. Environments

| | Development (local) | Test / staging (CI) | Production |
|---|---|---|---|
| Where | developer PC (Windows/Linux, Docker Desktop) | GitHub-hosted runner, created and destroyed per CI run (environment `staging-ci`) | AWS EC2 `c7i-flex.large`, Ubuntu 24.04 (existing host) |
| URL | `http://localhost:8080` | `https://localhost` on the runner | **https://veya-api-demo.duckdns.org** |
| Started by | `docker compose -f infra/docker-compose.yml up -d` (+ `mvnw spring-boot:run`) or `--profile app` | CI job `staging-deploy`: `deploy.sh veya-api:candidate --public` | workflow `deploy.yml`: `deploy.sh ghcr.io/atikin96/veya-api:sha-<commit> --public` |
| Compose files | `docker-compose.yml` | `docker-compose.yml` + `docker-compose.public.yml` | same as staging |
| Services | PostgreSQL 17 (+ API) | PostgreSQL 17, API, Caddy (HTTPS, internal CA for `localhost`) | PostgreSQL 17, API, Caddy (Let's Encrypt) |
| Image | built from source (`veya-api:local`) | image built in CI stage 4 | the same image, released to GHCR by CI stage 6 |
| Secrets | `infra/.env` from `infra/generate-env.sh` (random, git-ignored) | generated per run, destroyed with the runner | `infra/.env` on the server (mode 600, never leaves it) |
| Data | local volume `veya_veya-postgres-data` | throw-away (`down -v` at job end) | persistent volume, `pg_dump` before every deployment |
| Exposed ports | 127.0.0.1:5433 (DB), 127.0.0.1:8080 (API) | 80/443 only (checked: 5432/5433/8080 closed) | 80/443 only (checked from the internet after each deployment) |
| Spring profile | default (human-readable logs) | `prod` (JSON logs) | `prod` |
| Automated tests | `mvnw verify` (Testcontainers) | full pipeline + smoke test | post-deployment verification job |

Production topology (Docker Compose project `veya`, one internal bridge network, service names as DNS):

```mermaid
flowchart LR
    U["Internet clients"] -- "HTTPS 443 / HTTP 80 (redirect)" --> C["veya-proxy<br/>Caddy 2.8<br/>Let's Encrypt"]
    C -- "http://api:8080 (internal network)" --> A["veya-api<br/>Spring Boot, user veya<br/>HEALTHCHECK readiness"]
    A -- "postgres:5432 (internal network)<br/>veya_app_user / Flyway as veya_owner" --> P[("veya-postgres<br/>PostgreSQL 17<br/>volume veya-postgres-data")]
    G["GitHub Actions<br/>deploy.yml"] -- "SSH 22 (deploy key)" --> H["EC2 host<br/>infra/deploy/deploy.sh"]
    H -. "docker compose" .-> A
```

Startup order is enforced by health checks: PostgreSQL `pg_isready` → API (`depends_on: service_healthy`; readiness
= Flyway migrations applied + database reachable) → Caddy (`depends_on: api: service_healthy`).

## 2. How a deployment works

```mermaid
sequenceDiagram
    actor Dev as Developer
    participant CI as CI (ci.yml)
    participant R as GHCR
    participant D as deploy.yml
    participant H as EC2 host (deploy.sh)
    Dev->>CI: push to main
    CI->>CI: stages 1-5 (checks, build, tests, image, staging deployment)
    CI->>R: stage 6: push veya-api:sha-<commit>
    Dev->>D: Run workflow (revision, default = latest main)
    D->>D: gate: revision on main? CI green for it? image in GHCR?
    D->>H: SSH: git checkout <commit>, docker login (job token), deploy.sh <image> --public
    H->>H: lock, pg_dump backup, tag running image as rollback, pull, recreate API, wait healthy
    alt healthy
        H-->>D: exit 0
        D->>D: verify from outside: HTTPS readiness, /actuator/info revision, 401/200/308, closed ports
    else not healthy
        H->>H: print log, restore previous image, wait healthy
        H-->>D: exit 1 (workflow fails, checkout restored)
    end
```

Guarantees:

* **Only verified revisions:** the gate job refuses a revision that is not on `main`, has no *successful* CI push run
  on `main`, or has no released image. Failed tests/coverage/lint ⇒ no green CI ⇒ no image ⇒ no deployment.
* **No concurrent deployments:** workflow `concurrency: production-deploy` (queued, never cancelled midway) and a host
  lock (`flock`) in `deploy.sh`.
* **Zero data loss by design:** PostgreSQL is never recreated or removed by the script (only the API container is
  recreated); volumes are never deleted (`down -v` is never used on production); a `pg_dump` is taken first.
* **Flyway** runs inside the API at startup as `veya_owner`; readiness turns `UP` only after migrations succeeded,
  so a failing migration makes the release unhealthy and triggers the rollback.
* **Health-checked:** success = Docker health status `healthy` of the *new* image within 300 s; a crash loop or
  `unhealthy` fails fast.

## 3. One-time setup of production CD (repository owner)

The workflow is complete; it needs the SSH credentials of the EC2 host, which must never be committed. Until they are
configured, a run stops in the first deploy step with
`missing secrets in the GitHub environment 'production': EC2_HOST EC2_USER EC2_SSH_KEY EC2_KNOWN_HOSTS`.

1. **Create a dedicated deploy key** (do not reuse the personal EC2 key):
   ```powershell
   ssh-keygen -t ed25519 -N '""' -C "github-actions-veya-deploy" -f $HOME\.ssh\veya-deploy
   type $HOME\.ssh\veya-deploy.pub | ssh -i <your-ec2-key.pem> ubuntu@veya-api-demo.duckdns.org "cat >> ~/.ssh/authorized_keys"
   ```
2. **Pin the host key** (compare the fingerprint with `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the host):
   ```powershell
   ssh-keyscan -t ed25519 veya-api-demo.duckdns.org
   ```
3. **GitHub → Settings → Environments → New environment `production`**
   * *Deployment branches and tags*: **Selected branches → `main`**.
   * optional *Required reviewers*: yourself (adds a manual approval click before each production deployment).
   * **Environment secrets:**

     | Secret | Value |
     |---|---|
     | `EC2_HOST` | `veya-api-demo.duckdns.org` (or the Elastic/public IP) |
     | `EC2_USER` | `ubuntu` |
     | `EC2_SSH_KEY` | full content of `veya-deploy` (the **private** key, including the BEGIN/END lines) |
     | `EC2_KNOWN_HOSTS` | the output line(s) of step 2 |
   * **Environment variables** (only if different from the defaults): `VEYA_APP_DIR` (default `/home/ubuntu/veya`,
     the Git clone on the host), `VEYA_PUBLIC_URL` (default `https://veya-api-demo.duckdns.org`).
4. **AWS security group:** inbound TCP 22 must be reachable from GitHub-hosted runners (their IP ranges are large and
   change; use `0.0.0.0/0` for port 22 with key-only authentication, or a self-hosted runner). Keep 80/443 open; do
   **not** open 5432/5433/8080.
5. **Host prerequisites** (already true for the current host): Git clone of the repository at `VEYA_APP_DIR`,
   `infra/.env` created by `infra/generate-env.sh`, Docker usable by `ubuntu` (docker group or password-less `sudo`,
   the EC2 default). `VEYA_DOMAIN` / `VEYA_CORS_ALLOWED_ORIGINS` are taken over automatically from the running
   containers on the first run and recorded in `infra/.env`.

The GHCR image is pulled with the short-lived `GITHUB_TOKEN` of the run (logged out afterwards); no registry
password is stored anywhere.

## 4. Triggering

| Action | How |
|---|---|
| CI | automatic on every push and PR; manual: **Actions → CI → Run workflow** |
| Deploy latest `main` to production | **Actions → Deploy to production → Run workflow** (branch `main`, revision empty) |
| Deploy a specific revision / roll back | same, *revision* = full commit SHA (must be on `main` with a green CI run and a released image) |
| Emergency redeploy on the host | `cd ~/veya && sh infra/deploy/deploy.sh ghcr.io/atikin96/veya-api:sha-<commit> --public` |

## 5. Rollback

| Situation | What happens / what to do |
|---|---|
| New release does not become healthy | **automatic**: `deploy.sh` restores the previous image (`veya-api:rollback`), waits for it to be healthy, exits 1; the workflow restores the previous Git checkout and fails. Verified in every CI run (rollback drill). |
| Release is healthy but functionally wrong | run **Deploy to production** with the previous good *revision* (each released commit has its own immutable image `sha-<commit>`). |
| Release applied a database migration that must be undone | migrations are forward-only. Restore the backup taken just before that deployment: `ls -t ~/veya/infra/deploy/backups/` then `docker exec -i veya-postgres pg_restore -U postgres -d veya --clean --if-exists < infra/deploy/backups/<file>.dump`, then deploy the previous revision. |
| GitHub unavailable | on the host: `sh infra/deploy/deploy.sh veya-api:rollback --public` (previous image is kept locally). |

## 6. Secret management and security controls

| Secret | Stored in | Used by | Never |
|---|---|---|---|
| DB role passwords, JWT signing key | `infra/.env` on each host (mode 600; generated by `infra/generate-env.sh`) | Docker Compose → containers | in Git, in images, in GitHub, in logs |
| `EC2_SSH_KEY`, `EC2_KNOWN_HOSTS`, `EC2_HOST`, `EC2_USER` | GitHub **environment** `production` secrets | `deploy.yml` job `deploy` only | available to PRs/forks or other workflows; printed (GitHub masks them; the script only tests that they are non-empty) |
| `GITHUB_TOKEN` | issued per run, expires with the job | release (push, `packages: write`) / deploy (pull, `packages: read`) | stored on the host (logout after deploy) |

Controls: gitleaks scans the whole Git history in every CI run; `.gitignore` excludes `.env`, keys, dumps;
`permissions: contents: read` by default; SSH with a pinned host key (`StrictHostKeyChecking yes`) and a dedicated
deploy key; PostgreSQL and the API publish no ports in production (verified externally after every deployment);
image runs as non-root, is scanned by Trivy, OS packages upgraded; CodeQL + OSV + dependency review for code and
dependencies.

## 7. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `code-checks` fails at *Formatting* | file not formatted | `cd backend; .\mvnw.cmd spotless:apply`, commit |
| `code-checks` fails at *Lint* / *PMD* / *SpotBugs* | rule violation (file and line in the log; XML in artifact `lint-reports`) | fix the code; a deliberate exception needs `// NOPMD - reason` or a documented exclusion |
| `security` fails at *Secret scan* | secret-like string committed | remove it, **rotate** the secret, rewrite history if it was real |
| `security` fails at *OSV* | vulnerable dependency | upgrade it (Dependabot PRs help) |
| `integration-tests` fails with `Rule violated for bundle backend: lines covered ratio is …` | coverage below the gate | add tests |
| `integration-tests` cannot start containers | Docker on the runner | re-run the job |
| `docker-image` fails at *Trivy* | fixable HIGH/CRITICAL CVE | rebuild (base image updates), upgrade the library |
| `staging-deploy` fails at *Deploy* | API not healthy (log printed by `deploy.sh`) | read the log lines above the error; typical: configuration/migration error |
| Deploy: `missing secrets in the GitHub environment 'production'` | §3 not done | configure §3 |
| Deploy: `ssh: connect to host … port 22: Connection timed out` | security group blocks GitHub runners | §3 step 4 |
| Deploy: `Host key verification failed` | wrong/missing `EC2_KNOWN_HOSTS` | §3 step 2 |
| Deploy: `no successful CI run on main for <sha>` | CI failed or still running for that commit | wait for / fix CI |
| Deploy: `another deployment is running on this host` | concurrent run, or a killed run left a lock (`mkdir` fallback only) | wait; remove `infra/deploy/.deploy.lock.d` if stale |
| Deploy: `cannot pull ghcr.io/…` | package access | GitHub → Packages → `veya-api` → *Manage Actions access*: repository `veya` with *Read* |
| Deploy: `git checkout` fails | local modifications on the host clone | `git -C ~/veya status`; move the changes away (never `.env`) |

Useful commands on the host: `docker compose -f infra/docker-compose.yml -f infra/docker-compose.public.yml --profile
app ps`, `docker logs veya-api --tail 50`, `cat infra/deploy/deploy-history.log`.
