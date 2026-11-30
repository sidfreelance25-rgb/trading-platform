# Trading platform implementation plan

The table documents the development build. The real-money delivery sequence and API contracts are in [BACKEND.md](BACKEND.md). The required customer and operator pages are in [FRONTEND.md](FRONTEND.md).

| Phase | Backend | Frontend | Exit criteria |
| --- | --- | --- | --- |
| 1. Development foundation | Go API, liveness and database readiness, PostgreSQL and migration runner | React and TypeScript workspace shell, same-origin API status | Repeatable bootstrap, migration, builds, and smoke checks |
| 2. Synthetic OTC markets | Seeded OTC price model, ordered ticks, candle aggregation and history, public WebSocket | Instrument picker, live chart, history and connection states | Deterministic replay, OHLC parity, and recovery from a sequence gap |
| 3. Accounts and demo wallet | Registration, sessions, demo accounts, immutable ledger | Sign-in, virtual balance and wallet activity | Authorization and ledger reconciliation tests against PostgreSQL |
| 4. Prediction acceptance | Server-authoritative entry quotes, idempotent submission and atomic debits | Direction, duration and stake controls, pending predictions | Duplicate requests and concurrent debits preserve the correct balance |
| 5. Settlement and terminal | Recoverable expiry scheduling, durable quote evidence, settlement, account events | Chart overlays, countdowns, outcomes and account reconnect | Restart recovery, no duplicate credits, and an end-to-end demo flow |
| 6. Administration | Roles, audited instrument and payout policy configuration | Admin screens for authorized users | Authorization, audit trail, and policy changes affecting future predictions only |
| 7. Reliability and deployment | Metrics, load tests, backups, restore and deployment checks | Browser profiling, accessibility and responsive polish | Documented load results and verified recovery and deployment procedures |

## Development workflow

Use Node.js 24 and pnpm 11.25.0, the Go toolchain declared in `backend/go.mod`, and Docker Compose v2. If using Corepack, enable it before running pnpm.

```bash
./scripts/bootstrap.sh
./scripts/dev.sh
```

Open the frontend at `http://127.0.0.1:5173`. The API exposes `/healthz` for liveness and `/readyz` for database and schema readiness on port 8080. The workspace reads `/api/v1/status` through the Vite proxy. Settings and default ports are in `.env.example`. Keep `.env` in shell-compatible assignment syntax.

Run `./scripts/check.sh` for Go tests, Go vet, and the frontend production build. Stop the dev processes with Ctrl+C and run `./scripts/stop.sh` to stop PostgreSQL while preserving its volume. Alternatively, run `docker compose up --build` for the all-container workflow.

## Checkout verification

- A fresh PostgreSQL database applied all five migrations. A second run applied zero. A database upgraded with an open legacy prediction still returned its stored response on retry and settled it against the original price series.
- Health, readiness, API status, instrument listing, and candle history returned HTTP 200. A Chromium check received frames on both market and authenticated account WebSockets.
- The API smoke checked registration, session access, account isolation, concurrent debits, duplicate submission, expiry settlement, wallet reconciliation, reset, logout, and policy authorization.
- Chromium covered registration, login, logout, OTC chart styles and intervals, older history, reconnect after a skipped quote, prediction submission and settlement, virtual wallet history, and responsive layouts. A separate admin browser check saved a payout and displayed its audit entry.
- The funding API and standalone login, registration, and deposit pages are absent. The production provider and live-contract flows have no implementation to verify in this checkout.

## Operations verification

The API smoke covers wallet summary, ownership-scoped prediction detail, session listing and revocation, admin authorization, wallet reconciliation, and suspension and restoration. Set `SIMULATOR_BROWSER_ADMIN=1` and supply the role command when running the browser test to exercise the admin dashboard in a disposable database.

Grant administrator access to a designated account using the role command below. After signing in, open `/admin` directly or select **Administration** from the trading terminal or profile. The console manages virtual wallets and displays trade and wallet history. Deleted users lose access permanently and their financial records remain visible.

## Demo behavior

- EUR/USD OTC, GBP/USD OTC, and USD/JPY OTC generate one reproducible quote per UTC second. REST history and WebSocket updates use the same generator. The chart supports candles and a line view, six time intervals, older history, reconnect, fullscreen, and open prediction entry lines.
- Registration creates 10,000 virtual units and a ledger entry in the same transaction. Sessions expire after 12 hours. A balance reset requires all predictions to be settled and has a one-hour cooldown after a completed reset.
- Predictions use whole-second durations from 5 to 60 seconds and amounts from 1 to 1,000 virtual units. Acceptance records the entry price and payout in a transaction with the debit. Settlement uses the simulated tick at the whole UTC second of expiry. An equal tick refunds the stake. The initial profit payout is 80%, rounded down to the smallest wallet unit.
- The recovery worker scans PostgreSQL for expired predictions on startup and thereafter. PostgreSQL row locks and ledger constraints keep retries safe. Account sockets report versioned snapshots and the browser reloads activity after updates or reconnects.
- Administrators can pause markets, change future payouts, and review their audit history. To grant a role, create the account through the interface and run the command below from `backend` with `DATABASE_URL` supplied through the development environment. Use `user` to revoke the administrator role.

```bash
go run ./cmd/account-role admin@example.com admin
```

## Serve a demo preview

Run `./scripts/serve.sh` from the repository root after bootstrapping. It builds the frontend and serves the frontend, API, and WebSockets on one port. The local default is `127.0.0.1:3000`. Set `APP_ADDR=0.0.0.0:3000` if using a configured cloud HTTP preview. Set `SECURE_COOKIES=1` when the browser connects over HTTPS. Forward only the app port and keep PostgreSQL and metrics private.

`/healthz` checks process liveness. `/readyz` checks PostgreSQL and the required schema. Set `METRICS_ADDR=127.0.0.1:9108` to enable a private Prometheus-format endpoint at `/metrics` for request, settlement, socket, and database pool counters.

## Validation and recovery

```bash
./scripts/check.sh
(cd backend && go test -race ./...)
node scripts/smoke.mjs
node scripts/load.mjs
(cd frontend && pnpm exec playwright install chromium && pnpm test:browser)
```

Set `SIMULATOR_TEST_URL` if testing another port and `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use an installed compatible Chromium. Use a disposable database for the smoke and browser tests, which create demo accounts. To include policy administration in the smoke test, set `SIMULATOR_ROLE_COMMAND` to a built `account-role` binary and use the same test `DATABASE_URL` as the server. The load probe defaults to 50 concurrent market sockets. Set `SIMULATOR_LOAD_CLIENTS` to change the count. The crash-recovery check requires a dedicated migrated test database and a built API binary.

```bash
node scripts/recovery.mjs /path/to/built/server
```

For a PostgreSQL restore drill, dump to a protected location and restore into a new disposable database. The following example uses the default development Compose credentials.

```bash
umask 077
docker compose exec -T postgres pg_dump -U simulator -Fc simulator > /tmp/simulator-dev.dump
docker compose exec -T postgres createdb -U simulator simulator_restore
docker compose exec -T postgres pg_restore -U simulator --exit-on-error -d simulator_restore < /tmp/simulator-dev.dump
```

Verify restored account, prediction, and audit counts, then compare each wallet balance with the sum of its ledger deltas. Production-scale load and deployment remain separate validation targets.
