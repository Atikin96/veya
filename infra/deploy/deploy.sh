#!/bin/sh
# shellcheck disable=SC2086 # $DOCKER, $FILES and $state are deliberately word-split lists
# Health-checked deployment of one VEYA API image with automatic rollback (Stage 4 CD).
#
#   sh infra/deploy/deploy.sh <image> [--public]
#
#   <image>    a released image (ghcr.io/atikin96/veya-api:sha-<commit>, pulled) or a local tag (veya-api:candidate)
#   --public   also use infra/docker-compose.public.yml (Caddy on 80/443, no published API/database ports)
#
# Used by the production workflow (.github/workflows/deploy.yml, over SSH on the AWS EC2 host) and by the CI job
# "CD: staging deployment" (on the runner). Run from any directory; it works in the repository root.
#
# Steps: lock -> check configuration -> remember the running release -> fetch image -> recreate only the API
# container -> wait until Docker reports it healthy (readiness = Flyway migrated + database reachable) -> on failure
# print the container log and roll back to the previous image. PostgreSQL and its volume are never removed; with
# --public the database is first backed up with pg_dump (infra/deploy/backups, last 5 kept).
# Exit code 0 = new release healthy; 1 = deployment failed (rolled back if a previous release existed).
set -eu

IMAGE=${1:-}
MODE=${2:-local}
[ -n "$IMAGE" ] || { echo "usage: sh infra/deploy/deploy.sh <image> [--public]" >&2; exit 2; }

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT"
ENV_FILE=infra/.env
API=veya-api
ROLLBACK_TAG=veya-api:rollback
HISTORY=infra/deploy/deploy-history.log # git-ignored
TIMEOUT=${VEYA_DEPLOY_TIMEOUT:-300}

log() { printf '%s [deploy] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() {
    log "ERROR: $*" >&2
    # Under GitHub Actions (also over SSH, see deploy.yml) the reason becomes a run annotation.
    [ "${GITHUB_ACTIONS:-}" != true ] || echo "::error title=deploy.sh::$*"
    exit 1
}

# One deployment at a time on this host (GitHub Actions additionally serialises production deployments).
LOCK=infra/deploy/.deploy.lock
if command -v flock >/dev/null 2>&1; then
    exec 9>"$LOCK"
    flock -n 9 || die "another deployment is running on this host"
else # e.g. Git Bash on Windows: atomic mkdir lock
    mkdir "$LOCK.d" 2>/dev/null || die "another deployment is running on this host (or remove a stale $LOCK.d)"
    trap 'rmdir "$LOCK.d"' EXIT
fi

if docker info >/dev/null 2>&1; then
    DOCKER="docker"
elif sudo -n docker info >/dev/null 2>&1; then
    DOCKER="sudo -n docker"
else
    die "Docker is not available to user $(id -un)"
fi
FILES="-f infra/docker-compose.yml"
[ "$MODE" = "--public" ] && FILES="$FILES -f infra/docker-compose.public.yml"
compose() { $DOCKER compose $FILES --profile app "$@"; }

[ -f "$ENV_FILE" ] || die "$ENV_FILE not found - run 'sh infra/generate-env.sh' once on this host"
[ -w "$ENV_FILE" ] || die "$ENV_FILE is not writable by $(id -un)"

env_value() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1; }
# Replaces or appends one NON-secret setting in infra/.env, keeping the file (and its mode 600).
set_env() {
    tmp=$(mktemp)
    grep -v "^$1=" "$ENV_FILE" >"$tmp" || true
    [ -n "$2" ] && printf '%s=%s\n' "$1" "$2" >>"$tmp"
    cat "$tmp" >"$ENV_FILE"
    rm -f "$tmp"
}
container_env() {
    $DOCKER inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$1" 2>/dev/null | sed -n "s/^$2=//p" | head -n 1
}

# 1. Public settings must survive redeployments: exported value > infra/.env > value of the running container.
if [ "$MODE" = "--public" ]; then
    for pair in "VEYA_DOMAIN veya-proxy" "VEYA_CORS_ALLOWED_ORIGINS veya-api"; do
        set -- $pair
        eval "exported=\${$1:-}"
        if [ -n "$exported" ]; then
            [ "$(env_value "$1")" = "$exported" ] || { set_env "$1" "$exported"; log "recorded $1 in infra/.env"; }
        elif [ -z "$(env_value "$1")" ]; then
            running=$(container_env "$2" "$1")
            [ -n "$running" ] || die "$1 is not set (export it or add it to infra/.env)"
            set_env "$1" "$running"
            log "recorded $1 of the running stack in infra/.env"
        fi
    done
fi
compose config --quiet || die "invalid Docker Compose configuration"

# 2. Public hosts: back up the database before anything changes (Flyway migrations are forward-only; a backup makes
#    a release that migrated the schema revertible). Kept on the host only (mode 600, git-ignored), last 5 dumps.
if [ "$MODE" = "--public" ] && [ -n "$($DOCKER ps -q -f name='^veya-postgres$')" ]; then
    mkdir -p infra/deploy/backups
    chmod 700 infra/deploy/backups
    DB_NAME=$(env_value VEYA_DB_NAME)
    DB_NAME=${DB_NAME:-veya}
    dump="infra/deploy/backups/veya-$(date -u +%Y%m%dT%H%M%SZ).dump"
    (umask 077 && $DOCKER exec veya-postgres pg_dump -U postgres -d "$DB_NAME" -Fc >"$dump") \
        || { rm -f "$dump"; die "database backup failed - nothing was changed"; }
    log "database backup: $dump ($(du -h "$dump" | cut -f1))"
    # shellcheck disable=SC2012 # file names are generated above (no special characters)
    ls -1t infra/deploy/backups/*.dump | tail -n +6 | while read -r old; do rm -f "$old"; done
fi

# 3. Remember the running release for a rollback.
PREVIOUS_ID=$($DOCKER inspect -f '{{.Image}}' "$API" 2>/dev/null || true)
PREVIOUS_REF=$(env_value VEYA_API_IMAGE)
if [ -n "$PREVIOUS_ID" ]; then
    $DOCKER tag "$PREVIOUS_ID" "$ROLLBACK_TAG"
    log "running release: ${PREVIOUS_REF:-veya-api:local} ($PREVIOUS_ID), kept as $ROLLBACK_TAG"
else
    log "no running API container: first deployment on this host, no rollback target"
fi

# 4. Fetch the new image (released images come from the registry; local tags must exist).
case "$IMAGE" in
*/*)
    log "pulling $IMAGE"
    $DOCKER pull -q "$IMAGE" >/dev/null || die "cannot pull $IMAGE"
    ;;
*) $DOCKER image inspect "$IMAGE" >/dev/null 2>&1 || die "image $IMAGE does not exist on this host" ;;
esac
NEW_ID=$($DOCKER image inspect -f '{{.Id}}' "$IMAGE")
REVISION=$($DOCKER image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$IMAGE" 2>/dev/null || true)

# PostgreSQL first (unchanged services are not recreated), then only the API container is (re)created with the
# requested image. Volumes are never removed. The proxy is started once the API is healthy (finish_release).
start_release() {
    set_env VEYA_API_IMAGE "$1"
    timeout "$TIMEOUT" $DOCKER compose $FILES --profile app up -d --no-build --wait postgres \
        || die "PostgreSQL is not healthy - the API was not changed"
    compose up -d --no-build --no-deps api || log "docker compose up reported a failure - checking container health"
}
finish_release() {
    timeout "$TIMEOUT" $DOCKER compose $FILES --profile app up -d --no-build \
        || die "the API is healthy but the remaining services did not start"
}

# Waits until the API container runs the expected image and Docker reports it healthy.
wait_healthy() {
    expected=$1
    deadline=$(($(date +%s) + TIMEOUT))
    while [ "$(date +%s)" -lt "$deadline" ]; do
        state=$($DOCKER inspect -f '{{.Image}} {{.State.Status}} {{.RestartCount}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' \
            "$API" 2>/dev/null || echo "none missing 0 none")
        set -- $state
        if [ "$1" = "$expected" ]; then
            case "$2 $4" in
            "running healthy") return 0 ;;
            "running unhealthy") log "container is unhealthy"; return 1 ;;
            exited* | dead*) log "container stopped (status $2)"; return 1 ;;
            esac
            [ "$3" -gt 0 ] && { log "container is crash-looping (restarts: $3)"; return 1; }
        fi
        sleep 5
    done
    log "not healthy after ${TIMEOUT}s"
    return 1
}

log "deploying $IMAGE ($NEW_ID, revision ${REVISION:-unknown})"
start_release "$IMAGE"
if wait_healthy "$NEW_ID"; then
    finish_release
    log "SUCCESS: $API is healthy on $IMAGE"
    printf '%s deployed %s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$IMAGE" "$NEW_ID" "${REVISION:-}" >>"$HISTORY"
    exit 0
fi

log "FAILED: $IMAGE did not become healthy; last log lines of $API:"
$DOCKER logs --tail 40 "$API" 2>&1 || true
printf '%s failed %s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$IMAGE" "$NEW_ID" "${REVISION:-}" >>"$HISTORY"
if [ -z "$PREVIOUS_ID" ]; then
    die "deployment failed and there is no previous release to roll back to"
fi
log "ROLLBACK: restoring the previous release ($PREVIOUS_ID)"
start_release "$ROLLBACK_TAG"
if wait_healthy "$PREVIOUS_ID"; then
    finish_release
    set_env VEYA_API_IMAGE "$PREVIOUS_REF"
    printf '%s rolled-back %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${PREVIOUS_REF:-veya-api:local}" "$PREVIOUS_ID" >>"$HISTORY"
    die "deployment of $IMAGE failed; rolled back to the previous release, which is healthy"
fi
die "deployment of $IMAGE failed AND the rollback did not become healthy - manual action required (docs/ci-cd/DEPLOYMENT.md)"
