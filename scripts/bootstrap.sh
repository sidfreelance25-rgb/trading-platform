#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ ! -f .env ]]; then
  cp -n .env.example .env
fi
set -a
source ./.env
set +a

node --version
pnpm --version
go version
docker compose version
(cd frontend && pnpm install --frozen-lockfile)
(cd backend && go mod download)
docker compose up -d --wait --wait-timeout 60 postgres
(cd backend && go run ./cmd/migrate)
