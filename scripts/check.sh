#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
(cd backend && go test ./... && go vet ./...)
(cd frontend && pnpm build)
