#!/usr/bin/env bash
# Generate CI/CD keys and wire restricted SSH on the VPS.
# Does not modify AAPanel, Apache, MariaDB, Redis, or /www/wwwroot.
set -euo pipefail

APP_ROOT="${APP_ROOT:-/opt/trading-platform}"
SHARED="${APP_ROOT}/shared"
SECRETS="${SHARED}/secrets"
DEPLOY_DIR="${SHARED}/deploy"
REPO_SSH_URL="${REPO_SSH_URL:-git@github.com:sidfreelance25-rgb/trading-platform.git}"
MARKER="github-actions-trading-platform-deploy"

if [[ "$(id -un)" != "root" ]]; then
  echo "run as root" >&2
  exit 1
fi

mkdir -p "$SECRETS" "$DEPLOY_DIR"
chmod 700 "$SECRETS"

echo "[cicd] ensuring deploy scripts are present"
if [[ ! -x "${DEPLOY_DIR}/deploy.sh" ]]; then
  echo "missing ${DEPLOY_DIR}/deploy.sh — copy deploy/ there first" >&2
  exit 1
fi
chmod +x "${DEPLOY_DIR}/"*.sh
# Keep wrapper next to deploy.sh when invoked from a different path
wrapper_src="$(cd "$(dirname "$0")" && pwd)/ci-deploy-wrapper.sh"
if [[ -f "$wrapper_src" ]]; then
  wrapper_dst="${DEPLOY_DIR}/ci-deploy-wrapper.sh"
  if [[ "$(readlink -f "$wrapper_src")" != "$(readlink -f "$wrapper_dst" 2>/dev/null || true)" ]]; then
    install -m 0755 "$wrapper_src" "$wrapper_dst"
  else
    chmod 0755 "$wrapper_dst"
  fi
fi

GH_KEY="${SECRETS}/github_deploy_key"
if [[ ! -f "$GH_KEY" ]]; then
  echo "[cicd] generating read-only GitHub deploy key"
  ssh-keygen -t ed25519 -N '' -f "$GH_KEY" -C "trading-platform-vps-readonly"
fi
chmod 600 "$GH_KEY" "${GH_KEY}.pub"

ACTIONS_KEY="${SECRETS}/github_actions_vps_key"
if [[ ! -f "$ACTIONS_KEY" ]]; then
  echo "[cicd] generating GitHub Actions → VPS SSH key"
  ssh-keygen -t ed25519 -N '' -f "$ACTIONS_KEY" -C "github-actions-trading-platform"
fi
chmod 600 "$ACTIONS_KEY" "${ACTIONS_KEY}.pub"

echo "[cicd] writing ${SHARED}/deploy.env (private-repo ready)"
cat >"${SHARED}/deploy.env" <<EOF
# Non-secret deploy defaults for CI/CD and manual updates.
# Private key paths only — never put token values here.
BRANCH=main
REPO_URL=${REPO_SSH_URL}
REPO_HTTPS_URL=https://github.com/sidfreelance25-rgb/trading-platform.git
DEPLOY_SSH_KEY=${GH_KEY}
APP_ROOT=${APP_ROOT}
KEEP_RELEASES=5
EOF
chmod 600 "${SHARED}/deploy.env"

echo "[cicd] installing restricted authorized_keys entry for Actions"
mkdir -p /root/.ssh
chmod 700 /root/.ssh
AUTH=/root/.ssh/authorized_keys
touch "$AUTH"
chmod 600 "$AUTH"
# Remove previous managed entry if present
if grep -q "$MARKER" "$AUTH"; then
  grep -v "$MARKER" "$AUTH" >"${AUTH}.tmp" || true
  mv "${AUTH}.tmp" "$AUTH"
  chmod 600 "$AUTH"
fi
PUB="$(cat "${ACTIONS_KEY}.pub")"
# Forced command ignores arbitrary remote commands from a stolen workflow key surface.
printf 'command="%s",no-agent-forwarding,no-port-forwarding,no-X11-forwarding,no-pty %s %s\n' \
  "/opt/trading-platform/shared/deploy/ci-deploy-wrapper.sh" \
  "$PUB" \
  "$MARKER" >>"$AUTH"

chown -R trading:trading "$SHARED" 2>/dev/null || true
# Root must keep reading the Actions private key only for operator copy-out; trading needs deploy key for git if run as trading.
chown root:root "$ACTIONS_KEY" "${ACTIONS_KEY}.pub"
chmod 600 "$ACTIONS_KEY"
chown trading:trading "$GH_KEY" "${GH_KEY}.pub" "${SHARED}/deploy.env"
chmod 600 "$GH_KEY" "${SHARED}/deploy.env"

# Ensure github.com host key exists for deploy clones (no prompt in CI).
ssh-keygen -R github.com >/dev/null 2>&1 || true
ssh-keyscan -t ed25519,rsa github.com >> /root/.ssh/known_hosts 2>/dev/null || true
# trading user known_hosts for deploy key path
mkdir -p /home/trading/.ssh 2>/dev/null || mkdir -p "${APP_ROOT}/.ssh"
if getent passwd trading >/dev/null; then
  install -d -m 700 -o trading -g trading "$(getent passwd trading | cut -d: -f6)/.ssh" 2>/dev/null || true
  TRADING_HOME="$(getent passwd trading | cut -d: -f6)"
  if [[ -n "$TRADING_HOME" && -d "$TRADING_HOME" ]]; then
    touch "${TRADING_HOME}/.ssh/known_hosts"
    ssh-keyscan -t ed25519,rsa github.com >> "${TRADING_HOME}/.ssh/known_hosts" 2>/dev/null || true
    chown -R trading:trading "${TRADING_HOME}/.ssh"
    chmod 700 "${TRADING_HOME}/.ssh"
    chmod 600 "${TRADING_HOME}/.ssh/known_hosts"
  fi
fi
# Also for root deploy.sh runs
grep -q github.com /root/.ssh/known_hosts 2>/dev/null || ssh-keyscan -t ed25519,rsa github.com >> /root/.ssh/known_hosts 2>/dev/null || true

echo
echo "=== PUBLIC GitHub deploy key (add as read-only Deploy Key) ==="
cat "${GH_KEY}.pub"
echo
echo "=== Next: add Actions secrets (private values stay on this server) ==="
echo "VPS_DEPLOY_HOST = $(curl -4 -fsS ifconfig.me 2>/dev/null || hostname -I | awk '{print \$1}')"
echo "VPS_DEPLOY_USER = root"
echo "VPS_DEPLOY_SSH_KEY = (contents of ${ACTIONS_KEY} — copy via your own SSH, do not commit)"
echo
echo "Setup files written. Follow deploy/CICD_SETUP.md for GitHub UI steps."
