# Real-Time Digital Options Simulator

See the [implementation plan](IMPLEMENTATION_PLAN.md) for the phase sequence and current development commands.

## 1. Project overview
Build a production-quality, Quotex-inspired digital options terminal using virtual funds. Users predict whether an instrument's reference price will rise or fall by a fixed expiration time. This is not conventional buy/sell paper trading: there is no asset ownership, order matching, currency conversion, deposit or withdrawal. The experience should be fast, responsive and visually polished on desktop and mobile, with clearly labelled demo balances and simulated instruments. Do not copy proprietary branding or assets.

The initial market source is a deterministic dummy feed. The eventual choice between licensed external aggregated quotes and independently generated synthetic markets is explicitly deferred. Do not integrate a real provider yet. Real-money functionality is out of scope and must remain disabled; any future implementation requires separate regulatory, licensing, financial and security review.

## 2. Technology stack

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | React, TypeScript, Vite | Trading terminal and admin |
| UI | Tailwind CSS, Radix UI, Motion | Custom responsive design and transitions |
| Chart | TradingView Lightweight Charts, Canvas primitives | Candles, price line, entry and expiry overlays |
| Client state | Zustand, TanStack Query | UI state and REST server state |
| Browser performance | requestAnimationFrame, Web Workers where justified | Rendering and indicators |
| Backend | Go, net/http, Chi | API and domain engines |
| WebSocket | coder/websocket | Native streaming and account events |
| Database | PostgreSQL, pgxpool, sqlc | Durable transactional state |
| Market history | PostgreSQL partitioning; TimescaleDB if justified | Historical ticks and candles |
| Cache | Go memory; Redis when shared state is needed | Latest quotes, snapshots, distributed cache |
| Scheduling | Go priority queue and durable recovery | Expiration processing |
| Messaging | In-process channels initially; NATS JetStream when scaling | Internal events |
| Deployment | Linux, Docker Compose, Nginx | Private services and TLS |
| Observability | Prometheus, Grafana, structured logs, pprof | Metrics and profiling |
| Testing | Go tests, k6, Playwright | Correctness, load and browser testing |

Use JSON initially. Introduce binary encoding, distributed messaging and additional services only after profiling. Avoid Kubernetes, heavy ORMs and premature microservices.

## 3. Architecture

```mermaid
flowchart TD
  UI[React terminal] --> EDGE[Nginx HTTPS/WSS]
  EDGE --> API[Go HTTP API]
  EDGE --> WS[Go WebSocket gateway]
  SRC[Dummy market provider] --> MARKET[Market engine: ordered ticks]
  MARKET --> CANDLE[Candle engine]
  MARKET --> PRICE[In-memory price state]
  MARKET --> HIST[Durable tick journal / history]
  CANDLE --> WS
  PRICE --> WS
  API --> PRED[Prediction engine]
  WS --> PRED
  PRICE --> PRED
  PRED --> DB[(Private PostgreSQL)]
  DB --> SCHED[Recoverable expiry scheduler]
  HIST --> SETTLE[Settlement engine]
  SCHED --> SETTLE
  SETTLE --> DB
  DB --> OUTBOX[Transactional outbox]
  OUTBOX --> WS
```

Start as a modular Go application with a single authoritative market sequencer, separate bounded worker pools and independently deployable boundaries. Do not split into network services until needed. Keep PostgreSQL on the same host initially or in the same region over a private network. Never expose database or Redis ports publicly.

**Hot path:** provider → normalized tick → in-memory price and candle update → WebSocket fanout → browser. No synchronous database read for each chart tick. Persist settlement-relevant price evidence reliably; if durability falls behind, suspend acceptance/settlement rather than inventing prices.

**Transactional path:** authenticated request → authoritative entry quote → atomic PostgreSQL transaction → acknowledgement. Wallet changes and settlements are never acknowledged before commit. Historical writes use batches and separate resource limits.

## 4. Core modules

### Market engine (dummy only)
Define a provider interface for subscription, snapshot, history and health. Normalize ticks to instrument ID, source ID, sequence, event timestamp, receive timestamp and fixed-point price. Use deterministic seeded fixtures for tests and a continuously running dummy source for development. Label it simulated. Generate prices independently of user actions, stakes, balances and outcomes. Never allow admin controls to alter outcomes or retrospectively change prices. Detect stale, duplicate and out-of-order ticks; maintain a bounded buffer and source health status. No silent source switching during active predictions.

### Candle engine
Aggregate OHLC by UTC-aligned intervals (initially 1s, 5s, 15s, 30s, 1m, 5m). Maintain forming candles in memory; finalize and persist history asynchronously. Handle missing intervals explicitly; never fabricate executable prices. Provide paginated historical candles and snapshot-plus-sequence streaming without gaps or duplicates.

### Prediction engine
Accept instrument, direction UP/DOWN, virtual stake, duration and idempotency key. Validate authentication, account status, instrument availability, amount limits, feed freshness and balance. Capture authoritative quote and server time; lock payout and pricing policy version. Atomically debit wallet, create prediction and outbox event. Return entry price, accepted timestamp, expiry timestamp and prediction ID after commit. Reject stale or unavailable prices. Never trust client prices or clocks.

### Settlement engine
Use a Go min-heap for upcoming expirations, rebuilt from PostgreSQL on startup; periodic indexed recovery scan catches missed jobs. Default pricing policy (provisional): latest valid authoritative tick at or before expiry within a configured freshness window, after a bounded lateness allowance. Persist the exact quote reference and policy version. If evidence is missing, void and refund. Compare fixed-point prices: UP wins if exit > entry; DOWN wins if exit < entry; equality refunds stake. Win credits stake plus locked profit; loss credits nothing. Atomic state transition, ledger credit and outbox event; unique settlement constraint prevents double payout. Retry safely. Worker execution time must never determine exit price.

### Virtual wallet
Default configurable demo balance: 10,000 virtual units. Use integer minor units and explicit rounding rules for payouts. Maintain immutable ledger entries and transactional balance projection. Lock account row or use conditional atomic debit; enforce nonnegative balance. Reset only under explicit policy (initially disallow with open predictions); record reset in ledger. No real funds, payment endpoints or redeemable rewards.

### Authentication and administration
Secure password hashing (Argon2id), short-lived sessions/tokens, refresh rotation, role-based access, rate limiting and audit logs. Admin can manage instrument availability, future payout settings, demo account configuration and user status. Changes must not affect existing contracts. Admin cannot edit market prices, settled results or ledger history. Require MFA for privileged production accounts.

## 5. User experience

Desktop terminal: compact top bar with demo balance and account menu; instrument tabs and searchable asset picker; central chart; right-side prediction panel; open predictions and history panel. Mobile: responsive chart, compact prediction controls and accessible navigation without horizontal overflow. Dark premium visual system with consistent typography, spacing, contrast and restrained motion.

Chart requirements: candlestick and line views, interval selection, zoom/pan, crosshair, price axis, live price marker, entry and expiry lines, countdowns, history pagination, fullscreen, optional indicators (SMA/EMA/RSI after core). Update chart imperatively; do not rerender the entire React tree per tick. Use requestAnimationFrame for visual interpolation only; interpolated prices are never executable. Show connection state, stale feed, pending submission, accepted/rejected state and settlement feedback. Use server-clock offset for countdowns. Disable prediction controls during invalid feed conditions. Preserve accessibility and reduced-motion preferences.

## 6. API and streaming contract

Provisional REST endpoints (versioned `/api/v1`):

- `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`
- `GET /me`, `/wallet`, `/wallet/transactions`; `POST /wallet/reset`
- `GET /instruments`, `/instruments/{id}/candles`
- `POST /predictions`, `GET /predictions`, `GET /predictions/{id}`
- Admin endpoints for users, instruments, payout policies and audit logs.

Use REST for authoritative prediction commands initially; persistent WebSockets deliver market and account events. If WebSocket commands are added later, reuse the exact same idempotent domain handler.

Market events: `market.subscribe`, `market.unsubscribe`, `market.snapshot`, `market.tick`, `market.candle`, `market.status`. Account events: `prediction.accepted`, `prediction.settled`, `wallet.updated`, `server.time`. Include schema version, event ID, sequence and server timestamp. Authenticate private streams, validate origin, bound queues and message size, use heartbeat/reconnect with jitter. Coalesce disposable chart updates; never silently drop account events. On reconnect, resume or reload authoritative snapshots and account history.

## 7. Data model

| Table | Key fields / constraints |
|---|---|
| users | id, email unique, password_hash, status, role |
| sessions | id, user_id, token_hash, expiry, revoked_at |
| accounts | id, user_id, type DEMO, currency, balance_minor, version |
| wallet_entries | id, account_id, delta_minor, type, reference_id, created_at; unique operation reference |
| instruments | id, symbol, source_id, price_scale, status |
| payout_policies | id, instrument_id, duration, payout_bps, effective_at, version |
| predictions | id, account_id, instrument_id, direction, stake_minor, payout_bps, entry_tick_ref, entry_price, accepted_at, expires_at, status, idempotency_key; unique account/request key |
| settlements | prediction_id unique, exit_tick_ref, exit_price, outcome, credit_minor, policy_version, settled_at |
| market_ticks | source_id, instrument_id, sequence, event_time, received_at, price; unique source/instrument/sequence |
| candles | instrument_id, source_id, interval, bucket_start, OHLC, tick_count; unique bucket key |
| outbox | id, event_type, aggregate_id, payload, created_at, published_at |
| audit_logs | actor_id, action, target, metadata, timestamp |

Use UTC timestamps, fixed-point price integers, foreign keys, check constraints, migrations and indexes on pending expiration, account history and market time ranges. Keep immutable settlement evidence under an appropriate retention policy. Future external data retention must comply with licensing.

## 8. Repository layout

```text
project/
  README.md
  frontend/
    src/{app,features,components,charts,stores,api,ws}/
  backend/
    cmd/server/
    internal/{auth,account,market,candle,prediction,settlement,scheduler,wallet,websocket,storage,admin,outbox}/
    migrations/
    queries/
    go.mod
  contracts/
  infrastructure/{nginx,monitoring}/
  tests/{e2e,load}/
  docker-compose.yml
  .env.example
```

## 9. Performance and infrastructure

Initial development: local Docker Compose. Initial load-test baseline: 8 vCPU, 16 GB RAM, NVMe storage, same-host private PostgreSQL. This is a starting configuration, not a capacity guarantee. Use connection pooling, prepared SQL, bounded queues, per-instrument fanout, encode shared messages once, and separate market history I/O from wallet transactions. Preserve PostgreSQL WAL/fsync durability. Use TLS, encrypted off-host backups, restore drills, NTP and resource limits. Add Redis/NATS and horizontal gateways only when metrics justify them.

Provisional p95 targets under a documented workload: tick processing <1 ms; internal dispatch <5 ms; prediction commit <30 ms; client acknowledgement <150 ms on suitable networks; settlement <50 ms after eligible quote and lateness window; cached history <50 ms; smooth 60 FPS on representative devices. These are goals, not measured results. Benchmark at 1k, 5k and 10k concurrent sockets with realistic subscriptions, prediction bursts, reconnect storms and slow clients. Record CPU, memory, bandwidth, DB locks, commit latency, queue lag, dropped/coalesced ticks and browser frame times.

## 10. Security and correctness acceptance criteria

- No real-money features or misleading account labels.
- No outcome-dependent market generation or administrative outcome manipulation.
- Duplicate requests and concurrent debits cannot create duplicate predictions or negative balances.
- Concurrent/retried settlement cannot credit twice; wallet ledger reconciles with balance.
- Restart during acceptance or settlement recovers committed state and pending events.
- Missing/stale quotes produce documented rejection or void/refund, never guessed outcomes.
- All users subscribed to the same instrument receive the same authoritative price sequence.
- Reconnect restores chart and account state; slow clients cannot block the engine.
- Test authorization boundaries, XSS/CSRF as applicable, injection, rate limits and secret handling.
- No secrets in repository; no public database/cache ports.

## 11. Implementation roadmap for Codex

1. Scaffold repository, Go API, React terminal, Docker Compose, migrations, lint/test commands and environment examples.
2. Implement dummy provider, ordered tick pipeline, candle aggregation, history API and public market WebSocket. Build chart UI against this pipeline.
3. Implement authentication, demo account, immutable wallet ledger and atomic transaction tests.
4. Implement prediction acceptance, durable scheduler, settlement rules and transactional outbox; test duplicate requests, concurrency and restart recovery.
5. Complete terminal UI, asset picker, prediction controls, chart overlays, countdowns, account updates and responsive mobile layout.
6. Build admin panel with audited policy configuration and restricted roles.
7. Add metrics, security hardening, load tests, browser profiling, backup/restore and deployment documentation.

## 12. Instructions to Codex

Treat this README as the initial architecture and scope contract. Inspect existing files before modifying them. Implement incrementally, with tests and migrations in each phase. Prefer simple, measurable designs over speculative optimization. Keep domain logic independent of HTTP, WebSocket and market provider implementations. Do not replace the chosen stack or add infrastructure without documenting the reason. Do not claim performance targets have been achieved without reproducible measurements. Document setup commands and update this README as decisions are finalized. Ask before implementing real-money features, external feeds or changes to settlement policy. Start with Phase 1 only unless explicitly instructed to proceed further.

## 13. Open decisions

Final market source, source licensing, supported instrument list, exact payout/duration policy, quote freshness and lateness limits, peak concurrency, deployment region and retention periods are not yet finalized. Defaults in this document are provisional implementation choices. The dummy feed is the only market provider authorized for initial development. Future real-money support is not a simple payment integration and is outside this project phase.
