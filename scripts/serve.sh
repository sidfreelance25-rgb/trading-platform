#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ ! -f .env ]]; then
  printf '%s\n' 'Run ./scripts/bootstrap.sh first.' >&2
  exit 1
fi
set -a
source ./.env
set +a
export HTTP_ADDR="${APP_ADDR:-127.0.0.1:3000}"
export STATIC_DIR="$PWD/frontend/dist"
(cd frontend && pnpm build)
cd backend
exec go run ./cmd/server
