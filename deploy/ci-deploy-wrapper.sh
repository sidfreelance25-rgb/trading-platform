#!/usr/bin/env bash
# Forced-command entrypoint for GitHub Actions SSH deploys.
# Invoked via authorized_keys `command=...` — ignores attacker-supplied SSH remote commands.
set -euo pipefail

export APP_ROOT="${APP_ROOT:-/opt/trading-platform}"
export SHARED_DIR="${APP_ROOT}/shared"

if [[ -f "${SHARED_DIR}/deploy.env" ]]; then
  # shellcheck disable=SC1091
  set -a
  source "${SHARED_DIR}/deploy.env"
  set +a
fi

# Prefer the branch GitHub Actions passes through the SSH original command if present,
# but only allow a safe refname. Default remains whatever deploy.env/BRANCH sets (usually main).
if [[ -n "${SSH_ORIGINAL_COMMAND:-}" ]]; then
  # Expected form from workflow: deploy BRANCH=<name>
  if [[ "${SSH_ORIGINAL_COMMAND}" =~ ^deploy[[:space:]]+BRANCH=([A-Za-z0-9._/-]+)$ ]]; then
    export BRANCH="${BASH_REMATCH[1]}"
  elif [[ "${SSH_ORIGINAL_COMMAND}" != "deploy" ]]; then
    echo "rejected SSH command: ${SSH_ORIGINAL_COMMAND}" >&2
    exit 1
  fi
fi

exec /opt/trading-platform/shared/deploy/deploy.sh
