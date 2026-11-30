#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ ! -f .env ]]; then
  printf '%s\n' 'Run ./scripts/bootstrap.sh to create .env and prepare the database.' >&2
  exit 1
fi
set -a
source ./.env
set +a

build_dir=$(mktemp -d)
cleanup() {
  if [[ -n ${api_pid:-} ]]; then
    kill "$api_pid" 2>/dev/null || true
    wait "$api_pid" 2>/dev/null || true
  fi
  if [[ -n ${frontend_pid:-} ]]; then
    kill "$frontend_pid" 2>/dev/null || true
    wait "$frontend_pid" 2>/dev/null || true
  fi
  rm -rf -- "$build_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

(cd backend && go build -o "$build_dir/api" ./cmd/server)
"$build_dir/api" &
api_pid=$!
(
  cd frontend
  exec node node_modules/vite/bin/vite.js --host "${FRONTEND_HOST:-127.0.0.1}" --port "${FRONTEND_PORT:-5173}"
) &
frontend_pid=$!
wait -n "$api_pid" "$frontend_pid"
