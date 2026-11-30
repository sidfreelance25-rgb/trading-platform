# Project Environment Setup

This guide applies to the local development build, which uses simulated prices and virtual balances. See [BACKEND.md](BACKEND.md) for the real-money implementation and provider requirements.

## Purpose
Make the project runnable on a fresh PC, VPS, or Codex/cloud agent. This is a development bootstrap guide, not a production deployment guide. Read README.md, FRONTEND.md and BACKEND.md first.

## 1. Required tools

| Tool | Requirement |
|---|---|
| Git | Current stable |
| Go | Version declared in backend/go.mod; use a supported stable release when initializing |
| Node.js | Node 24 LTS, or the version pinned by the repository |
| pnpm | Exact version pinned in package.json packageManager |
| Docker Engine / Desktop + Compose v2 | Local PostgreSQL and optional Redis |
| PostgreSQL client | Optional for manual debugging |
| sqlc | Pin a release compatible with the repository configuration |
| curl | API smoke tests |

Use Ubuntu/Linux on VPS and cloud agents; on Windows prefer WSL2 Ubuntu with Docker Desktop integration. macOS may use Homebrew. Install Go and Node from official distributions or a trusted version manager. Do not assume sudo, Docker, internet access or background services are available in cloud agents.

Verify:

```sh
git --version
go version
node --version
pnpm --version
docker version
docker compose version
```

If pnpm is missing, install the exact repository-pinned version using `npm install -g pnpm@<version>` (replace the placeholder). For a new repository, select and record the version first. Never silently upgrade existing dependency versions.

## 2. First-time project initialization (only if missing)

Codex must inspect the repository before scaffolding. Do not overwrite existing files or reinitialize an existing project.

- Backend: initialize a Go module using the repository's actual module path (`go mod init <module-path>`). Add Chi v5, Coder WebSocket, pgx v5, and required testing/configuration dependencies using `go get`; commit go.mod and go.sum. Configure sqlc and SQL migrations. Pin tool versions and provide a migration command (e.g. goose).
- Frontend: scaffold React + TypeScript with Vite (`pnpm create vite frontend --template react-ts`) only if frontend does not exist. Add React Router, Zustand, TanStack Query, Lightweight Charts, Radix primitives, Motion, React Hook Form, Zod, Lucide and Tailwind using their compatible versions. Configure Tailwind's Vite integration where applicable. Use native browser WebSocket; no Socket.IO.
- Add root scripts, `.env.example`, `.gitignore`, Compose configuration, health endpoints, deterministic demo seed and dummy market provider. Commit lockfiles. No real payments or external market feed.

## 3. Standard bootstrap for an existing checkout

The following is the required command contract; implement these scripts if absent before claiming setup is complete.

```sh
git clone <repository-url>
cd <repository-directory>
cp .env.example .env  # only if .env does not exist
./scripts/bootstrap.sh
./scripts/dev.sh
```

`bootstrap.sh` must check prerequisites, install frontend dependencies with `pnpm install --frozen-lockfile`, download Go modules with `go mod download`, install pinned development tools, start local database dependencies, wait for readiness, run migrations and optionally seed demo data. It must be safe to rerun and must not delete volumes or overwrite secrets.

`dev.sh` starts the Go API and Vite development server, handles shutdown cleanly and prints actual URLs. Provide PowerShell equivalents or document WSL2 usage. Also provide `docker compose up --build` as a full-container alternative.

## 4. Local services and configuration

| Service | Suggested development endpoint |
|---|---|
| Frontend | http://localhost:5173 |
| Go API | http://localhost:8080 |
| Health | http://localhost:8080/healthz |
| WebSocket | ws://localhost:8080/ws/market and /ws/account |
| PostgreSQL | 127.0.0.1:5432 (only when host access is needed) |
| Redis | Optional; private Compose network |

Use the actual route names from BACKEND.md if different. Prefer Vite proxy for API/WebSocket traffic. Inside Compose use service DNS names (e.g. `postgres`), not localhost. Bind database host ports to loopback only, or omit them for container-only use.

`.env.example` must document DATABASE_URL, API_PORT, allowed origins, authentication secrets, dummy market configuration and optional Redis URL. Generate local secrets; never commit `.env` or use development secrets in production. Frontend VITE_* values are public and must not contain secrets.

## 5. Cloud coding agent / restricted environment

- Inspect installed tools and network permissions before installation. Use user-local tool installations if root is unavailable.
- Install locked dependencies and run builds/tests. Do not provision paid resources or request production credentials.
- If Docker is unavailable, use an available local PostgreSQL service or a provided disposable test database. Never connect to production. If no database is available, run unit tests with test doubles and report integration tests as blocked.
- For preview environments, bind frontend/API to 0.0.0.0 only as required by the platform, use assigned ports and configure the preview origin. Keep database private.
- Do not claim a service is running if the agent cannot maintain background processes. Provide reproducible commands instead.

## 6. Verification and everyday commands

```sh
cd backend && go test ./... && go vet ./...
# In a separate shell from project root:
cd frontend && pnpm build
```

Also run frontend lint/type checks, unit tests, database integration tests, and a WebSocket smoke test. Verify registration/login, virtual wallet, dummy ticks, chart updates, prediction creation and settlement when implemented. Provide `scripts/check.sh`, `scripts/stop.sh` and documented logs. Use `docker compose down` without `-v` for normal shutdown.

## 7. Privacy and developer identity isolation (mandatory)

The project must build, test and run without personal accounts or personal information.

- Never embed personal names, emails, phone numbers, GitHub usernames, account identifiers, machine names or absolute personal filesystem paths in code, documentation, configuration, fixtures or generated files.
- Do not modify global Git configuration or automatically use existing personal Git credentials, tokens, SSH keys or cloud credentials. Do not read or copy unrelated credential files.
- For a new Go module without an approved repository path, use a neutral path such as `example.com/trading-platform/backend`. Do not invent a personal GitHub namespace.
- Use fictional test identities with reserved `example.com` addresses and project-specific database/service accounts. Generate local secrets and keep them outside version control.
- Ignore `.env` files (except `.env.example`), private keys, local logs, credential files and machine-specific IDE settings. Never expose secrets through frontend variables or logs.
- Do not create, authenticate to, configure or push to a remote repository without explicit authorization. Local setup must work without GitHub login.
- Before any authorized commit, verify effective author and committer identity, including environment overrides. Do not commit automatically during bootstrap. For a new repository, use a generic repository-local identity; for an existing repository, obtain approval before changing its local identity.

```sh
# Run inside the project repository only, when authorized.
git config --local user.name "Project Developer"
git config --local user.email "developer@example.com"
git var GIT_AUTHOR_IDENT
git var GIT_COMMITTER_IDENT
```

Inspect project files and staged changes for accidental personal information or secrets before committing. Report findings without printing sensitive values. Do not rewrite existing history or delete credentials without explicit approval.

Generic commit identity does not guarantee anonymity: remote authentication, hosting account ownership and provider logs may still identify the account holder. Existing commits are unaffected. Use dedicated project credentials only if remote access is later authorized.

## Definition of done
A fresh checkout can be bootstrapped with documented commands, without manual source edits. No personal account or personal information is required, effective Git identity is checked before any authorized commit, dependencies and tools are pinned, migrations are repeatable, dummy data works offline after dependencies are installed, and all available checks pass. Report missing tools, failed tests, restricted network access and any unimplemented scripts explicitly. Do not change the agreed architecture merely to accommodate a temporary agent limitation.
