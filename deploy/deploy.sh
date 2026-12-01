#!/usr/bin/env bash
# Isolated update script for trading-platform on a shared AAPanel VPS.
# Restarts only trading-platform.service. Does not touch Apache, MariaDB,
# Redis, AAPanel, or /www/wwwroot Laravel sites.
set -euo pipefail

umask 077

APP_ROOT="${APP_ROOT:-/opt/trading-platform}"
SHARED_DIR="${APP_ROOT}/shared"
# Optional non-secret deploy settings (REPO_URL, BRANCH, DEPLOY_SSH_KEY, etc.)
if [[ -f "${SHARED_DIR}/deploy.env" ]]; then
  # shellcheck disable=SC1091
  set -a
  source "${SHARED_DIR}/deploy.env"
  set +a
fi

APP_USER="${APP_USER:-trading}"
SERVICE_NAME="${SERVICE_NAME:-trading-platform.service}"
REPO_URL="${REPO_URL:-https://github.com/sidfreelance25-rgb/trading-platform.git}"
BRANCH="${BRANCH:-main}"
RELEASES_DIR="${APP_ROOT}/releases"
TOOLS_DIR="${APP_ROOT}/tools"
LOG_DIR="${SHARED_DIR}/logs"
LOCK_FILE="${APP_ROOT}/.deploy.lock"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
NEW_RELEASE="${RELEASES_DIR}/${TIMESTAMP}"
LOG_FILE="${LOG_DIR}/deploy-${TIMESTAMP}.log"

log() {
  local msg="[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*"
  printf '%s\n' "$msg" | tee -a "$LOG_FILE"
}

die() {
  log "ERROR: $*"
  exit 1
}

require_root_or_app_user() {
  if [[ "$(id -un)" != "root" && "$(id -un)" != "$APP_USER" ]]; then
    die "run as root or ${APP_USER}"
  fi
}

acquire_lock() {
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$LOCK_FILE"
    flock -n 9 || die "another deploy is in progress"
  else
    if [[ -e "$LOCK_FILE" ]]; then
      die "lock file exists: ${LOCK_FILE}"
    fi
    : >"$LOCK_FILE"
    trap 'rm -f "$LOCK_FILE"' EXIT
  fi
}

validate_env() {
  [[ -d "$APP_ROOT" ]] || die "APP_ROOT missing: $APP_ROOT"
  [[ -f "${SHARED_DIR}/.env" ]] || die "shared .env missing: ${SHARED_DIR}/.env"
  [[ -x "${TOOLS_DIR}/node/bin/node" ]] || die "Node toolchain missing under ${TOOLS_DIR}/node"
  [[ -x "${TOOLS_DIR}/go/bin/go" ]] || die "Go toolchain missing under ${TOOLS_DIR}/go"
  [[ -x "${TOOLS_DIR}/pnpm/home/pnpm" || -x "${TOOLS_DIR}/node/bin/pnpm" ]] || die "pnpm missing"
  # shellcheck disable=SC1091
  set -a
  source "${SHARED_DIR}/.env"
  set +a
  [[ -n "${DATABASE_URL:-}" ]] || die "DATABASE_URL unset in shared .env"
  [[ -n "${HTTP_ADDR:-}" ]] || die "HTTP_ADDR unset in shared .env"
}

with_tools() {
  export PATH="${TOOLS_DIR}/node/bin:${TOOLS_DIR}/go/bin:${TOOLS_DIR}/pnpm/home:${PATH}"
  export GOPATH="${TOOLS_DIR}/gopath"
  export GOCACHE="${TOOLS_DIR}/gocache"
  export GOTOOLCHAIN="${GOTOOLCHAIN:-local}"
  export PNPM_HOME="${TOOLS_DIR}/pnpm/home"
  mkdir -p "$GOPATH" "$GOCACHE" "$PNPM_HOME"
}

fetch_sources() {
  local staging="${NEW_RELEASE}/.src"
  local https_fallback="${REPO_HTTPS_URL:-https://github.com/sidfreelance25-rgb/trading-platform.git}"
  mkdir -p "$staging"
  log "fetching ${BRANCH} from ${REPO_URL} (no credentialed git config written)"
  # Disposable staging tree — .git is always deleted before the release is activated.
  # Prefer SSH deploy key when configured (required for private repos). If the key is
  # not yet registered on GitHub, fall back to HTTPS for public repositories.
  local cloned=0
  if [[ -n "${DEPLOY_SSH_KEY:-}" && -f "${DEPLOY_SSH_KEY}" ]]; then
    export GIT_SSH_COMMAND="ssh -i ${DEPLOY_SSH_KEY} -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
    if git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$staging" >>"$LOG_FILE" 2>&1; then
      cloned=1
    else
      log "SSH clone failed (deploy key missing on GitHub or repo auth issue); trying HTTPS fallback"
      rm -rf "$staging"
      mkdir -p "$staging"
    fi
  fi
  if [[ "$cloned" -eq 0 ]]; then
    if ! GIT_TERMINAL_PROMPT=0 git clone --depth 1 --branch "$BRANCH" "$https_fallback" "$staging" >>"$LOG_FILE" 2>&1; then
      die "git clone failed for both SSH (${REPO_URL}) and HTTPS (${https_fallback})"
    fi
  fi
  rm -rf "${staging}/.git"
  rm -rf "${staging}/.github" "${staging}/.cursor" 2>/dev/null || true
  find "$staging" -maxdepth 2 -name '.env' -type f -delete 2>/dev/null || true
}

build_release() {
  local staging="${NEW_RELEASE}/.src"
  with_tools
  log "installing frontend dependencies"
  (
    cd "${staging}/frontend"
    pnpm install --frozen-lockfile >>"$LOG_FILE" 2>&1
    pnpm build >>"$LOG_FILE" 2>&1
  )
  log "building go binaries"
  mkdir -p "${NEW_RELEASE}/bin" "${NEW_RELEASE}/frontend"
  (
    cd "${staging}/backend"
    CGO_ENABLED=0 go build -o "${NEW_RELEASE}/bin/api" ./cmd/server >>"$LOG_FILE" 2>&1
    CGO_ENABLED=0 go build -o "${NEW_RELEASE}/bin/migrate" ./cmd/migrate >>"$LOG_FILE" 2>&1
  )
  cp -a "${staging}/frontend/dist" "${NEW_RELEASE}/frontend/dist"
  # Keep deploy helpers in the release and refresh the persistent shared copy.
  mkdir -p "${NEW_RELEASE}/deploy" "${SHARED_DIR}/deploy"
  if [[ -d "${staging}/deploy" ]]; then
    cp -a "${staging}/deploy/." "${NEW_RELEASE}/deploy/"
    cp -a "${staging}/deploy/." "${SHARED_DIR}/deploy/"
    chmod +x "${SHARED_DIR}/deploy/"*.sh 2>/dev/null || true
  fi
  # Remove sources after build to minimize footprint and accidental edits.
  rm -rf "${NEW_RELEASE}/.src"
  chown -R "${APP_USER}:${APP_USER}" "$NEW_RELEASE" "${SHARED_DIR}/deploy" || true
}

run_migrations() {
  # shellcheck disable=SC1091
  set -a
  source "${SHARED_DIR}/.env"
  set +a
  log "running migrations for this project database only"
  if [[ "$(id -un)" == "root" ]]; then
    sudo -u "$APP_USER" -E env DATABASE_URL="$DATABASE_URL" "${NEW_RELEASE}/bin/migrate" >>"$LOG_FILE" 2>&1
  else
    DATABASE_URL="$DATABASE_URL" "${NEW_RELEASE}/bin/migrate" >>"$LOG_FILE" 2>&1
  fi
}

activate_release() {
  local previous=""
  if [[ -L "${APP_ROOT}/current" ]]; then
    previous="$(readlink -f "${APP_ROOT}/current" || true)"
  fi
  ln -sfn "$NEW_RELEASE" "${APP_ROOT}/current.new"
  mv -Tf "${APP_ROOT}/current.new" "${APP_ROOT}/current"
  log "activated release ${NEW_RELEASE}"
  if systemctl list-unit-files "${SERVICE_NAME}" >/dev/null 2>&1; then
    log "reloading ${SERVICE_NAME} only"
    systemctl restart "$SERVICE_NAME"
    sleep 2
    systemctl is-active --quiet "$SERVICE_NAME" || {
      log "service failed after restart; attempting rollback"
      if [[ -n "$previous" && -d "$previous" ]]; then
        ln -sfn "$previous" "${APP_ROOT}/current.new"
        mv -Tf "${APP_ROOT}/current.new" "${APP_ROOT}/current"
        systemctl restart "$SERVICE_NAME" || true
      fi
      die "service unhealthy after deploy"
    }
  else
    log "systemd unit ${SERVICE_NAME} not installed yet; skipping restart"
  fi
}

health_check() {
  # shellcheck disable=SC1091
  set -a
  source "${SHARED_DIR}/.env"
  set +a
  local url="http://${HTTP_ADDR}/healthz"
  # When bound to 0.0.0.0, probe loopback with the same port.
  local port="${HTTP_ADDR##*:}"
  url="http://127.0.0.1:${port}/healthz"
  log "health check ${url}"
  local body
  body="$(curl -fsS --max-time 5 "$url" || true)"
  [[ "$body" == *'"status":"ok"'* || "$body" == *'"status": "ok"'* ]] || die "health check failed: ${body}"
  local ready
  ready="$(curl -fsS --max-time 5 "http://127.0.0.1:${port}/readyz" || true)"
  [[ "$ready" == *'"status":"ready"'* || "$ready" == *'"status": "ready"'* ]] || die "ready check failed: ${ready}"
  log "health checks passed"
}

prune_releases() {
  mapfile -t releases < <(ls -1dt "${RELEASES_DIR}"/* 2>/dev/null || true)
  local count="${#releases[@]}"
  if (( count <= KEEP_RELEASES )); then
    return 0
  fi
  local i
  for (( i=KEEP_RELEASES; i<count; i++ )); do
    local current_target
    current_target="$(readlink -f "${APP_ROOT}/current" || true)"
    if [[ "${releases[$i]}" == "$current_target" ]]; then
      continue
    fi
    log "pruning old release ${releases[$i]}"
    rm -rf "${releases[$i]}"
  done
}

main() {
  require_root_or_app_user
  mkdir -p "$RELEASES_DIR" "$LOG_DIR" "$NEW_RELEASE"
  if [[ "$(id -un)" == "root" ]]; then
    chown -R "${APP_USER}:${APP_USER}" "$APP_ROOT"
  fi
  acquire_lock
  validate_env
  log "starting deploy branch=${BRANCH} release=${TIMESTAMP}"
  fetch_sources
  build_release
  run_migrations
  activate_release
  health_check
  prune_releases
  log "deploy completed successfully"
}

main "$@"
