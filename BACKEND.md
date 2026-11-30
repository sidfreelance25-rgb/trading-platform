# Backend Product & Engineering Specification

**Project:** Real-Time Digital Options Simulator  
**Audience:** Codex, backend engineers, infrastructure engineers and QA  
**Companion documents:** `README.md`, `FRONTEND.md`  
**Scope:** Production-quality, low-latency digital-options experience with virtual funds and a replaceable dummy market source.

## 1. Scope and non-negotiable invariants

Implement the backend for a Quotex-inspired terminal, not a conventional exchange. Users select an instrument, stake virtual units and predict UP or DOWN at a fixed expiration. There is no matching engine, custody, asset ownership, FX conversion, real-money deposit, withdrawal, payment SDK or redeemable reward. Funding screens link to a backend-controlled demo reset; withdrawal is unavailable. Do not implement simulated top-ups or withdrawals without explicit scope approval. All account types and API responses must identify funds as virtual and non-redeemable.

Market data selection is deferred. Implement only a dummy feed behind a provider interface. Do not select or implement a production OTC pricing algorithm or integrate an external vendor. The dummy feed must be independent of user actions, stakes, balances and outcomes. All users on an instrument see the same authoritative sequence. No admin price overrides, retrospective price edits, outcome manipulation or silent source switching.

Invariants: no negative balances; no duplicate debits or credits; one settlement per prediction; no accepted acknowledgement before durable commit; no client-authoritative quote or time; no fabricated settlement evidence; no database read per chart tick; bounded memory and queues; all critical operations recover after restart.

## 2. Technology stack and where to use it

| Component | Technology | Purpose |
|---|---|---|
| Language | Go | Concurrent API, market engine, scheduler and settlement |
| HTTP | net/http + Chi | Routing, middleware, REST |
| WebSockets | github.com/coder/websocket | Native market and account streams |
| Database | PostgreSQL | Durable accounts, immutable ledger, contracts, ticks, outbox |
| Database client | pgx/v5 + pgxpool | Private pooled SQL connections |
| Query generation | sqlc | Typed queries; explicit transaction boundaries |
| Migrations | goose (proposed) | Versioned schema upgrades |
| Live state | Go goroutines, bounded channels, immutable snapshots, ring buffers | Ordered market state and fanout |
| Expiry | container/heap, timers, SQL recovery | Durable recoverable scheduling |
| Cache | In-process first; Redis optional | Shared cache, rate limits only when distributed |
| History | Native PostgreSQL partitioning when justified; TimescaleDB optional | Time-range queries and retention |
| Messaging | In-process initially; NATS JetStream optional | Distributed market and account events |
| Logging | log/slog | Structured redacted logs |
| Metrics | Prometheus, Grafana | Latency, saturation and correctness |
| Profiling | Go pprof, runtime metrics | CPU, allocation, GC and contention |
| Testing | Go testing, race detector, real PostgreSQL integration tests, k6 | Correctness, recovery and throughput |
| Deployment | Linux, Docker Compose, Nginx | HTTPS/WSS and private backend networking |

Pin compatible stable dependency versions at implementation time. Prefer stdlib and explicit SQL. No heavy ORM, Kafka, Kubernetes, Redis or NATS dependency in the first critical path. Use JSON initially, benchmark before introducing binary encoding. Go is the chosen backend, not a guarantee of performance.

## 3. Architecture and runtime boundaries

```mermaid
flowchart TD
  UI[Browser] --> EDGE[Nginx HTTPS/WSS]
  EDGE --> API[Go HTTP API]
  EDGE --> WS[Go WebSocket gateway]
  DUMMY[Dummy provider] --> SEQ[Per-instrument sequencer]
  SEQ --> LIVE[Latest quote + candle state]
  LIVE --> WS
  SEQ --> JOURNAL[Bounded durable tick journal writer]
  JOURNAL --> DB[(Private PostgreSQL)]
  DB --> WATERMARK[Durable quote watermark]
  WATERMARK --> ACCEPT[Prediction acceptance]
  API --> ACCEPT
  ACCEPT --> DB
  DB --> HEAP[Recoverable expiry heap]
  HEAP --> SETTLE[Settlement worker]
  SETTLE --> DB
  DB --> OUTBOX[Outbox dispatcher]
  OUTBOX --> WS
  LIVE --> HIST[Candle writer]
  HIST --> DB
```

Start with one Go server process and logical modules; isolate market, account and history resources with bounded pools and queues. A single authoritative sequencer owns each instrument. Separate processes later only after profiling and designing ownership/fencing. PostgreSQL is private on the same host initially, or same-region private network when scaled. Browser communicates only with HTTPS/WSS. No public DB/cache/metrics/profiling ports.

Hot path: receive → validate → assign ordered identity → publish immutable quote → aggregate candles → fanout. History batches and settlement evidence persistence do not block every chart render. Acceptance may use only a durable eligible quote; if the durable watermark lags beyond configured limits, stop accepting new contracts and show degraded status. Never bypass this for latency. A live visual quote can be newer than the eligible execution quote; disclose the actual accepted entry in the acknowledgement.

Transactional path: capture eligible quote → authorize and validate → lock account and commit prediction, ledger, outbox → respond. Settlement uses recorded price evidence and immutable terms, never latest cache alone. Account events are durable; market UI updates are recoverable and may be coalesced.

## 4. Repository layout and dependency rules

```text
backend/
  cmd/server/main.go
  internal/
    config/       # validated environment settings
    domain/       # IDs, money, quote, prediction types, errors
    auth/         # credentials, sessions, authorization
    account/      # account lifecycle, profile
    wallet/       # ledger, reset, balance projection
    market/       # provider contract, simulator, sequencer, journal
    candle/       # aggregation, snapshots, history
    prediction/   # acceptance and read model
    settlement/   # deterministic result and transactional transition
    scheduler/    # heap, recovery scans, retries
    websocket/    # connection hub, subscriptions, account replay
    httpapi/      # routes, DTOs, middleware
    admin/        # policy management, audit
    outbox/       # durable event publication
    storage/      # pgxpool, generated sqlc repositories
    observability/
  migrations/
  queries/
  sqlc.yaml
  go.mod
  go.sum
  Dockerfile
  .env.example
contracts/
  openapi.yaml
  asyncapi.yaml
  examples/
tests/
  load/
  integration/
infrastructure/
  nginx/
  monitoring/
  compose.yaml
```

Domain and use cases must not import HTTP or WebSocket adapters. Inject clock, ID generator, provider and repository interfaces where they enable deterministic tests. Keep transaction ownership in application use cases; repositories must support using the same pgx transaction. Do not create generic repository abstractions that hide SQL locks or error semantics. Use context cancellation and deadlines end-to-end.

## 5. Canonical data representation

- UUID identifiers for external entities; monotonic sequence within each instrument/source epoch for quotes.
- UTC PostgreSQL `timestamptz`; RFC3339 timestamps in JSON, with documented precision. Server controls contract timing; monotonic Go clock controls elapsed duration and scheduling, UTC controls durable timestamps. Detect unhealthy clock skew and pause acceptance.
- Fixed-point price: signed int64 plus immutable instrument scale, validated positive and bounded. Serialize price and other potentially unsafe int64 values as decimal strings; never rely on JS floating-point for settlement.
- Virtual money: integer minor units, two decimal places by provisional default; JSON strings for minor units. Demo opening balance 1,000,000 minor units = 10,000 virtual units. Do not call this redeemable currency.
- Payout: integer basis points representing profit percentage (8500 = 85%). Total win credit = stake + floor(stake × payout_bps / 10000). Use checked arithmetic or wider integer intermediate; define overflow limits.
- Persist policy version, source identity and epoch, entry/exit quote identity, price scale, timestamps and exact price values. Configuration changes never rewrite historical contract terms.

## 6. Database schema and indexing

Implement migrations and sqlc queries before handlers. The following schema is logical; name changes require updating contracts and companion docs. All timestamps UTC; foreign keys and check constraints enforce valid domains.

| Table | Essential fields and constraints |
|---|---|
| users | id PK, normalized email UNIQUE, password_hash, status, role, created_at, updated_at |
| sessions | id PK, user_id FK, refresh_hash UNIQUE, family_id, expires_at, revoked_at, created_at |
| accounts | id PK, user_id FK, type DEMO only, currency/unit label, balance_minor >= 0, version >= 0, UNIQUE(user_id,type) |
| wallet_entries | id PK, account_id FK, delta_minor, balance_after_minor, account_version, type, operation_id, prediction_id nullable, created_at; UNIQUE(account_id,operation_id), UNIQUE(account_id,account_version) |
| instruments | id PK, symbol UNIQUE, label, source_id, price_scale, status, created_at |
| payout_policies | id PK, instrument_id FK, version, duration_ms, payout_bps, min/max stake, effective_at, immutable after use |
| pricing_policies | id PK, version, max_quote_age_ms, lateness_ms, rule, tie_rule, immutable after use |
| market_ticks | source_id, instrument_id, epoch, sequence, event_time, received_at, price_minor; unique quote identity; positive price |
| candles | source_id, instrument_id, epoch, interval_ms, bucket_start, open/high/low/close, tick_count, revision; unique bucket key |
| predictions | id PK, account_id FK, instrument_id FK, direction, stake_minor, payout_bps, payout_policy_id, pricing_policy_id, source_id, epoch, entry_sequence, entry_price, price_scale, accepted_at, expires_at, status, idempotency_key, request_hash; UNIQUE(account_id,idempotency_key) |
| settlements | prediction_id PK/FK, exit_sequence nullable, exit_price nullable, exit_event_time, outcome, void_reason, credit_minor, settled_at |
| outbox | id PK, account_id FK, account_event_seq, event_type, payload, created_at, published_at; UNIQUE(account_id,account_event_seq) |
| account_event_counters | account_id PK, last_seq; transactional counter for replay order |
| audit_logs | id PK, actor_id, action, target, sanitized metadata, occurred_at |
| password_reset_tokens / verification_tokens | token_hash UNIQUE, user_id FK, expires_at, consumed_at (phase 2) |
| notifications / support_tickets | optional phase 2/3 tables; not required for trading core |

Indexes: pending predictions `(expires_at,id) WHERE status='OPEN'`; account prediction history `(account_id,accepted_at DESC,id)`; ledger `(account_id,account_version DESC)`; ticks `(instrument_id,source_id,epoch,event_time DESC,sequence DESC)`; candle lookup `(instrument_id,source_id,interval_ms,bucket_start DESC)`; unpublished outbox `(created_at,id) WHERE published_at IS NULL`; session user and expiry indexes. Use keyset pagination. Do not partition prematurely; when partitioning ticks by time, PostgreSQL uniqueness constraints must include partition keys or use an independent durable identity registry. Preserve exact entry/exit evidence in prediction/settlement rows so retention cannot erase audit facts. No direct balance edits: all changes via ledger transaction. Restrict application DB role from updating/deleting ledger entries; migrations use separate role.

## 7. Market interface and dummy feed

```go
// Illustrative contract; define concrete DTOs and context semantics in code.
type Provider interface {
    Run(ctx context.Context, emit func(Tick) error) error
    Snapshot(ctx context.Context, instrumentID string) (Quote, error)
    Health() ProviderHealth
}
```

Use test fixtures with deterministic clock and seed; development dummy feed emits configured instruments and intervals. Clearly mark source `SIMULATED`. Do not design final pricing model now. Each normalized tick contains source, epoch, instrument, sequence, event time, receive time, price and scale. Reject malformed/nonpositive/duplicate ticks; use bounded ordering buffer where applicable, documented lateness and health policy. Epoch identity must survive restarts or change explicitly; never reuse sequence identity. Keep last quote and bounded replay ring per instrument. Atomic immutable snapshots avoid shared mutable races.

Journal batches use pgx COPY or bounded inserts with idempotent identity checks. Advance durable watermark only after successful commit, and only across contiguous committed sequences (explicitly mark detected gaps). For crash recovery reload latest committed quotes and reconcile before accepting. Feed health: STARTING, LIVE, STALE, DEGRADED, CLOSED, HALTED. Separate chart status from execution eligibility. Do not treat dummy source as live forex. No source changes while predictions remain open unless a documented void/refund procedure applies.

## 8. Candle aggregation and history

Support initial intervals 1s, 5s, 15s, 30s, 60s, 300s. Bucket start = UTC event time rounded down to interval. First ordered tick sets open/high/low/close; subsequent ticks update extrema and close; tick_count increments. Deterministic order by event time then sequence. Finalize after configured lateness watermark, not arbitrary arrival time. Late corrections before finalization increment revision; after finalization reject or explicitly version a correction according to policy, never silently mutate settlement evidence.

No ticks in interval means gap, not fabricated executable price. Frontend may render whitespace. Keep active candles in memory and persist closed candles in batches with separate pool/resource limits. Backfill from durable ticks on startup and reconcile closed buckets idempotently. History endpoint returns chronological OHLC, interval, source/epoch, revision and snapshot watermark. Cap request limits and date ranges; use cursor pagination for older candles. Ensure snapshot-to-stream handoff has no gaps: register subscription with sequencer, capture snapshot and watermark, buffer subsequent events, deliver snapshot then buffered events. If replay buffer overflows, require resnapshot.

## 9. Authentication, accounts and sessions

Registration creates normalized unique email, Argon2id password hash, demo account, opening ledger entry and account event in one transaction. Use random salts and benchmark password hashing parameters on target host; bound concurrent expensive operations. Generic login/recovery errors; no account enumeration. Require email verification policy to be configurable, with no fake verification in production. Local development can use a mail capture service; external email provider remains undecided.

Use opaque random session credentials or short-lived access JWT plus rotating opaque refresh token (proposed default: access JWT in memory, refresh token in Secure HttpOnly SameSite cookie). Store only hashed refresh tokens. Rotate atomically, detect reuse and revoke token family. Validate issuer, audience, expiry, algorithm and revocation policy. Origin checks and CSRF protection for cookie-authenticated mutations; CORS allowlist only when required. Rate-limit login/register/recovery by account and IP; generic 429 response. Account suspension blocks new predictions, but committed predictions must still settle. Password change revokes other sessions. Admin requires RBAC and production MFA; do not expose privileged endpoints until MFA exists.

## 10. Wallet and funding flows

Wallet is a transactional balance projection of immutable signed ledger entries. Types: OPENING_CREDIT, STAKE_DEBIT, WIN_CREDIT, DRAW_REFUND, VOID_REFUND, DEMO_RESET_ADJUSTMENT. Loss has no credit; settlement record documents outcome. Each ledger row stores balance_after and account_version. Every operation has deterministic unique operation identity.

Lock account row first for any wallet-mutating transaction. Check sufficient balance and configured stake limits. Increment account version and insert ledger row within same commit. Reset uses same lock, checks no OPEN predictions, applies target minus current balance (may be negative), records adjustment and emits event. Enforce cooldown/rate policy and idempotency. Zero adjustment may return unchanged balance without ledger mutation, but request result must be retry-safe. Never trust frontend balance. Use reconciliation job comparing sum of ledger deltas to account balance; discrepancies alert and halt affected account mutations rather than silently repair.

Deposit page: GET reset eligibility and POST reset. No actual deposit endpoint. Withdrawal page: informational disabled state, no payout or banking APIs. Do not create mock payment confirmations, collect payment details or represent virtual units as actual funds.

## 11. Prediction acceptance transaction

Input: instrument_id, direction UP/DOWN, stake_minor, duration_ms and Idempotency-Key. User/account identity from authenticated context. No client price, timestamp, payout or expiry override. Validate schema, amount, duration and account status. Obtain immutable eligible quote and policy snapshot from market engine. Define accepted_at as server decision time at validation under account lock, before commit; only acknowledge after commit. Capture/revalidate quote freshness and policy eligibility under lock immediately before insertion. Abort if processing exceeded admission deadline or insufficient remaining contract duration. Never backdate to client click. Document exact semantics in UI.

```text
BEGIN
  lock account row FOR UPDATE
  find prediction by account + idempotency key
  if found: verify canonical request hash; return prior result after commit
  verify account, stake, current permitted policy and durable eligible quote
  derive accepted_at and expires_at; freeze all contract terms
  insert prediction OPEN
  debit account and append unique ledger entry
  allocate account event sequence(s); insert outbox events
COMMIT
  return prediction + authoritative wallet snapshot/version
  notify scheduler (best effort; durable scan guarantees recovery)
```

Same key + same canonical payload returns original committed result; same key + different payload returns 409. Recheck idempotency before rejecting a retry due to current market status. If commit outcome unknown, query by key on reconnect/retry; do not blindly debit again. Lock ordering: account → prediction → counter; all mutation paths follow it. Keep transactions short, no network calls to external services while locked. Policy changes use immutable versions and explicit eligibility synchronization, not an unprotected mutable cache. Test simultaneous acceptance, reset, suspension and settlement.

## 12. Scheduler and settlement

Lifecycle: OPEN → WON / LOST / DRAW / VOID. No manual result editing. Processing leases if introduced are separate from contractual status. Expiry heap stores prediction ID and due time, not authority. On startup load OPEN rows in bounded batches, immediately queue overdue rows. Periodic indexed scan reconciles missed enqueue events. Use bounded worker pool; do not spawn an unbounded goroutine per prediction. Schedule after expiry plus bounded lateness allowance; use source watermark/health to establish evidence completeness. Requeue temporary failures with capped backoff; alert on oldest unsettled age.

Provisional rule from README: select latest valid durable tick at or before expires_at, within max_quote_age, same source/instrument/epoch; order by event_time DESC then sequence DESC. Wait configured lateness allowance and verify evidence completeness. If gap, invalid source or missing evidence remains after policy deadline, void and refund. Do not select a post-expiry quote or worker execution-time price. Freeze policy versions; no later configuration changes to open contracts. Multiple predictions at same expiry may reuse one immutable quote lookup where source and policy agree.

| Direction | Exit vs entry | Outcome | Wallet credit |
|---|---|---|---|
| UP | greater | WON | stake + profit |
| UP | smaller | LOST | zero |
| DOWN | smaller | WON | stake + profit |
| DOWN | greater | LOST | zero |
| either | equal | DRAW | stake |
| either | evidence unavailable | VOID | stake |

Example: stake 10,000 minor units (100 virtual units), payout 8500 bps, win credit 18,500 minor units; net profit 8,500. Draw/void returns 10,000. Compare integer prices exactly.

Settlement transaction locks account then prediction, rechecks OPEN, inserts settlement with unique prediction_id, updates terminal status, adds credit ledger row if applicable, updates account and outbox, commits. Duplicate jobs return existing outcome. If no credit, still publish result. No external effects before commit. Database unavailable means retry, not automatic void; only the pricing policy can decide missing evidence. Recovery requires durable journal and account consistency. Publish result after commit; client countdown is presentation only.

## 13. REST API contract

Prefix `/api/v1`. JSON request/response. Use OpenAPI as the machine-readable source, generate TypeScript DTOs or validate shared schemas. Do not return raw DB models. Authenticated endpoints derive account ownership from session; admin scope is separate. Cursor pagination includes stable sort and bounded limit. Responses use consistent timestamp and integer-string conventions. Do not cache private data in CDN.

| Method | Endpoint | Purpose | Phase |
|---|---|---|---|
| POST | /auth/register | Create user and demo wallet | 1 |
| POST | /auth/login | Authenticate and establish session | 1 |
| POST | /auth/refresh | Rotate refresh token | 1 |
| POST | /auth/logout | Revoke session | 1 |
| GET | /me | Profile, account and capability bootstrap | 1 |
| GET | /instruments | Available assets, source label, price scale, status, policy summary | 1 |
| GET | /instruments/{id}/candles | Historical candles and watermark | 1 |
| GET | /wallet | Authoritative balance and account version | 1 |
| GET | /wallet/transactions | Ledger history | 1 |
| GET | /wallet/reset-eligibility | Current/target balance, restrictions | 1 |
| POST | /wallet/reset | Idempotent demo reset | 1 |
| POST | /predictions | Atomic prediction acceptance | 1 |
| GET | /predictions | Filter OPEN/terminal results with pagination | 1 |
| GET | /predictions/{id} | Owner-only contract and settlement details | 1 |
| GET | /predictions/by-request/{key} | Reconcile uncertain submit result | 1 |
| POST | /ws/ticket | Short-lived single-use private stream ticket | 1 |
| GET | /status | Sanitized service and market availability | 1 |
| POST | /auth/forgot-password | Request recovery token | 2 |
| POST | /auth/reset-password | Consume recovery token | 2 |
| POST | /auth/verify-email | Consume verification token | 2 |
| PATCH | /me | Update approved profile/preferences | 2 |
| GET/DELETE | /sessions, /sessions/{id} | List/revoke sessions (GET list; DELETE specific) | 2 |
| POST | /auth/change-password | Authenticated credential change | 2 |
| GET | /wallet/transactions/{id} | Owner-only ledger receipt | 2 |
| GET/PATCH | /notifications, /notifications/{id} | List and mark read (GET list; PATCH specific) | 2 |
| GET/POST | /support/tickets | Support ticket list/create | 3 |
| GET/POST/PATCH | /admin/* | Restricted audited administration, see section 16 | 3 |

Phase values here are feature-release groupings aligned with frontend P1/P2/P3, not the sequential backend implementation steps in section 22. Proposed extensions (reset eligibility, by-request, tickets, etc.) must be added to shared contracts before frontend integration. No real-money deposit/withdraw endpoints.

Example submission (illustrative):

```http
POST /api/v1/predictions
Authorization: Bearer <access-token>
Idempotency-Key: 369bbd4c-cc44-4f91-84df-60f3d3ade9a8
Content-Type: application/json

{"instrument_id":"sim-eurusd","direction":"UP","stake_minor":"10000","duration_ms":60000}
```

Example successful response (201 initially, 200 for an idempotent replay):

```json
{
  "prediction": {
    "id": "pred_example",
    "instrument_id": "sim-eurusd",
    "direction": "UP",
    "status": "OPEN",
    "stake_minor": "10000",
    "payout_bps": 8500,
    "entry_price_minor": "108492",
    "price_scale": 5,
    "source": "SIMULATED",
    "source_epoch": "epoch_example",
    "entry_sequence": "24571",
    "accepted_at": "2026-01-01T12:00:00.000Z",
    "expires_at": "2026-01-01T12:01:00.000Z"
  },
  "wallet": {"type":"DEMO","balance_minor":"990000","version":"2","redeemable":false},
  "request_id":"req_example"
}
```

IDs above are illustrative placeholders, not production UUID values. The replay response must preserve immutable acceptance fields; current status and wallet snapshot may have advanced, so include version and define replay semantics explicitly. Never revert frontend state using an older snapshot. An expired accepted contract still returns the original contract identity, not a new rejection.

Standard error envelope:

```json
{"error":{"code":"MARKET_STALE","message":"Instrument is temporarily unavailable.","request_id":"req_example","retryable":true}}
```

HTTP 400 malformed input, 401 invalid/expired session, 403 forbidden/account restricted, 404 unknown or unauthorized resource as appropriate, 409 idempotency conflict/reset blocked, 422 invalid stake/duration/insufficient balance, 429 rate limit, 503 feed or storage unavailable. Use stable machine codes (INSUFFICIENT_BALANCE, MARKET_STALE, MARKET_CLOSED, INVALID_DURATION, IDEMPOTENCY_CONFLICT, RESET_BLOCKED, ACCOUNT_RESTRICTED, RATE_LIMITED, SERVICE_UNAVAILABLE). Never expose SQL, stack traces, internal hosts or credentials. Retry headers where applicable. Unknown network/commit outcome is reconciled by idempotency key, not treated as a definitive rejection.

## 14. Native WebSocket protocol

Use same-origin `/ws/market` and `/ws/account` as proposed endpoints; separate connections isolate disposable chart traffic from reliable account events. Validate Origin before upgrade, set read/write deadlines, bounded frame size and heartbeat. Account authentication via short-lived single-use ticket minted by authenticated REST or approved session mechanism; never put long-lived token into URL. If ticket travels in URL, redact query strings from logs. Enforce authorization on every private subscription; close on logout/revocation. No browser connections to providers.

Envelope:

```json
{
  "v": 1,
  "type": "market.tick",
  "event_id": "event_example",
  "stream_id": "sim-eurusd:epoch_example",
  "seq": "24571",
  "server_time": "2026-01-01T12:00:00.000Z",
  "data": {"instrument_id":"sim-eurusd","price_minor":"108492","price_scale":5,"source":"SIMULATED","event_time":"2026-01-01T12:00:00.000Z"}
}
```

| Event | Direction | Data and delivery |
|---|---|---|
| market.subscribe | client → server | instrument, interval, optional last stream cursor |
| market.unsubscribe | client → server | subscription ID or instrument/interval |
| market.snapshot | server → client | current quote, forming candle, source status, sequence boundary |
| market.tick | server → client | normalized display quote and authoritative quote identity |
| market.candle | server → client | complete OHLC snapshot, revision, interval, bucket, final flag |
| market.status | server → client | health, execution eligibility, simulated label |
| account.resume | client → server | last applied account sequence |
| account.snapshot | server → client | balance/version, open predictions, account event watermark |
| prediction.accepted | server → client | committed contract and account version |
| prediction.settled | server → client | outcome, exit evidence, credit and account version |
| wallet.updated | server → client | authoritative balance/version, demo type |
| server.time | both | server receive/send timestamp and optional client correlation ID |
| stream.resync_required | server → client | reason and snapshot instructions |
| error | server → client | stable error code, request correlation |

Use separate delivery sequence per logical stream from source tick sequence when coalescing. An intentional display skip must not look like an undetected delivery gap; use a range watermark or resnapshot protocol. Never derive authoritative candle extremes from a downsampled client stream. Encode shared payload once per instrument/interval where possible. One writer goroutine per connection (or equivalent serialized writes), bounded outbound queues, no global network write lock; isolate slow peers. Coalesce disposable tick/current candle updates; preserve final candle data by snapshot recovery. Disconnect and replay private stream if queue fills instead of dropping account events. Explicitly limit subscriptions, connections per IP/account, inbound rate and message bytes. Authenticate again after reconnect; backoff with jitter. REST remains authoritative command channel; no duplicate WebSocket prediction handler in MVP.

## 15. Transactional outbox and account replay

Outbox events inserted within the same transaction as account/prediction change; account event sequence allocated under consistent lock order. Dispatcher polls with bounded batches, retries with backoff, and publishes at least once; duplicate event IDs are expected. In-process broadcast initially, NATS JetStream later. `published_at` means dispatched, not acknowledged by every browser. Keep replayable account history for configured retention; account snapshots plus watermark allow full resync if cursor too old. Snapshot and watermark must reflect one consistent database snapshot. Preserve per-account ordering or make clients detect and recover gaps. On restart replay unpublished events. Never rely on a transient channel as the only proof of a committed event. Monitor oldest unpublished age and retry counts. Do not put tokens or unnecessary PII into payload.

## 16. Administration, settings and support

Separate `/api/v1/admin` namespace and role middleware. Proposed endpoints: GET users/user detail, PATCH user status, GET instruments, PATCH instrument availability, GET/POST payout policy versions, GET predictions/settlements read-only, GET wallet ledger read-only, GET audit logs and operational metrics summaries. Configuration changes affect new predictions only; publish audited versions and validate bounds. Admin cannot manually credit funds outside an approved audited demo reset policy, edit ledger, choose winning/losing users, alter prices, rewrite outcomes or delete evidence. Support can inspect only necessary data; no passwords, refresh tokens or unrestricted exports. Audit actor, role, action, target, reason, request ID and sanitized before/after values. Restrict admin access, require MFA, step-up authentication for sensitive configuration and least privilege. Support tickets/notifications are asynchronous non-critical modules, never block quote flow or settlement. Public status endpoint exposes availability only, not topology/secrets.

## 17. Performance engineering and resource isolation

- Preallocate bounded buffers and reuse immutable encoded market payloads when measured useful. Avoid goroutine-per-tick-per-client, unbounded queues and shared hot mutexes. Benchmark allocation before introducing object pools.
- Use per-instrument sequencers, shard ownership if needed. Separate market broadcast from database operations. Context deadlines for queries and lock acquisition; tune pgx pools based on DB capacity, not connections count. Allocate separate limited pool or semaphore for history writes/queries so they cannot starve transactional operations.
- Same-host PostgreSQL via private Docker TCP or Unix socket where practical; no internet RTT in critical DB path. Enable durable WAL, fsync and synchronous_commit; do not trade correctness for benchmark speed. Measure disk flush p95/p99 and lock contention.
- Use indexed keyset queries, bounded time ranges, EXPLAIN ANALYZE in test/staging, batched writes. Monitor table/index growth, WAL, autovacuum and backups. Cache immutable history pages only when justified, with bounded TTL and revision-aware keys.
- Set HTTP header/body limits, request deadlines (different WS upgrade policy), admission limits and graceful backpressure. Reject new predictions on overload rather than accepting without durable evidence. Keep settlement and replay available under partial outages where safe.
- Profile CPU, heap, block/mutex and scheduler latency under sustained load. Tune GC only after measurements. Optimize fanout bandwidth before changing language or protocol. Coalesce market updates, never account commits.

| Metric | Initial target (p95 unless stated) |
|---|---|
| Tick normalization + in-memory calculation | <1 ms |
| Internal market dispatch | <5 ms |
| Prediction server processing including DB commit | <30 ms |
| Client-observed prediction acknowledgement | <150 ms on suitable network |
| Settlement after eligible quote and lateness allowance | <50 ms |
| Cached historical response | <50 ms |
| Frontend chart | 60 FPS target, measured by frontend tests |

These are goals, not proven numbers. Define workload, hardware, network, price rate, history size, active predictions and burst patterns before asserting success. Measure p50/p95/p99/max, errors, queue lag, CPU, memory, disk and outbound bandwidth. Example fanout: 10,000 clients × 10 messages/s × 100 payload bytes = 100,000 messages/s and 80 Mbps payload (excluding transport overhead). Multiple subscriptions increase demand. Start on 8 vCPU/16 GB/NVMe load-test baseline; no guaranteed concurrency. Realistic peak active users remains open.

## 18. Deployment, configuration and operations

Docker Compose development: Nginx, Go service, PostgreSQL, optional metrics stack. Optional Redis only for proven shared-state requirement. Build multi-stage non-root Go image, minimal runtime dependencies, healthchecks, resource limits, explicit persistent volume. Same-origin `/api` and `/ws` routed to Go; configure WebSocket upgrade, idle timeouts and TLS. No public DB, Redis, pprof or metrics ports. Firewall only required access; SSH via restricted administration route. Encrypted off-host backups, restore drills and documented recovery objectives. Production requires capacity and availability review; single host is a single point of failure.

Suggested configuration (validate at startup; no real credentials committed):

```dotenv
APP_ENV=development
HTTP_ADDR=:8080
DATABASE_URL=postgres://example@postgres:5432/simulator
MARKET_PROVIDER=dummy
DEMO_OPENING_BALANCE_MINOR=1000000
DEMO_RESET_TARGET_MINOR=1000000
PUBLIC_ORIGIN=http://localhost:3000
# Quote age, lateness, durations, stakes and payout policy require documented defaults.
```

Keep secret signing keys, DB passwords and mail credentials in secret storage/environment injection, not git or client bundles. Set UTC and time synchronization. Liveness checks process only; readiness checks migrations and required DB/feed state, with separate instrument-level execution health. Graceful shutdown stops new accepts, finishes or rolls back in-flight transactions, drains outbox/journal bounded by timeout, closes sockets with reconnect signal, and recovers durable pending state next start. Run migrations once per deployment under lock; prefer additive backward-compatible changes. Do not silently start accepting with incompatible schema.

## 19. Observability and alerts

Structured logs include request_id, prediction_id, instrument_id, operation and error code; redact credentials, session IDs, personal data and WebSocket ticket query strings. Use low-cardinality metric labels (never user/prediction IDs). Track HTTP and WS latency, open connections, subscription counts, disconnect reasons, coalesced messages, queue depths, source age, journal watermark lag, candle gaps, DB pool wait, transaction duration, lock conflicts, pending expiry age, settlement outcomes, outbox lag, reconciliation mismatches and restart recovery. Alert on stale execution quotes, missing evidence, balance mismatch, oldest unsettled age, exhausted disk, DB errors and sustained latency. Keep pprof private and gated. Provide dashboards for market pipeline, transaction pipeline and gateway saturation. Optional OpenTelemetry traces once service boundaries justify them; sample and redact.

## 20. Security and abuse prevention

TLS everywhere externally; strong secrets and rotation; parameterized SQL via sqlc; Argon2id; role checks and resource ownership on every handler; secure cookies and CSRF/origin protection; rate limits and request bounds. Reject invalid direction, scale, overflow, unsupported durations and client price overrides. Prevent mass account/reset abuse with configurable limits; avoid punitive or outcome-dependent pricing. Limit expensive queries, subscription churn and login hashing. Use secure headers and strict same-origin defaults. Never log access/refresh tokens or raw passwords. Dependency and container scanning, `govulncheck`, least-privilege DB roles, encrypted backups, production admin MFA. Validate restore process. Record audit evidence for configuration and account changes. No user-personalized market generation. Real-money or payment features cannot be enabled merely via environment flag; require separate approved architecture and compliance review.

## 21. Testing and acceptance criteria

Unit tests: fixed-point rounding/overflow, OHLC boundaries, duplicate/out-of-order ticks, price eligibility, all UP/DOWN/equal/void outcomes, expiry policy, idempotency canonicalization, authorization, clock injection. Property/fuzz tests: ledger conservation and nonnegative balances, deterministic settlement, parser limits. Run `go test ./...`, `go test -race ./...`, `go vet ./...`, `govulncheck ./...`; use real PostgreSQL integration tests for SQL constraints and locking, not only mocked repositories.

Integration scenarios: register creates wallet/ledger exactly once; concurrent requests cannot overspend; same key same payload returns same ID; different payload returns conflict; timeout after commit reconciles; two workers cannot settle twice; reset racing acceptance is serialized; policy change does not alter existing contract; account suspension still permits settlement; missing quote voids/refunds per policy; journal lag halts acceptance; restart before/after each transaction commit recovers; outbox duplicates/reconnect converge; unauthorized account access denied; replay snapshot has no missing state; slow clients cannot block price engine; historical writes under load do not starve wallet commits.

Load tests with k6 (HTTP + WebSocket): 1k, 5k and 10k concurrent connections in stages, 1/10/30 market updates per second, realistic instrument mix, simultaneous expiry and prediction bursts, slow consumers, reconnect storm, history pagination, DB restart/failure injection. Long soak test with stable heap, file descriptors and latency. Record machine profile, DB size, build commit, rate, scenario duration and raw reports. Avoid capacity claims until measurements exist. Frontend E2E via Playwright verifies authoritative accepted price and expiry, countdown, wallet version, duplicate submission prevention, result display and offline recovery. No mocked transactions in production.

## 22. Implementation roadmap for Codex

1. Foundation: inspect existing repo, establish Go modules, config, domain primitives, migrations, pgx/sqlc, HTTP health, Docker Compose, CI and contract skeleton. Verify local boot and tests.
2. Market pipeline: dummy provider, sequencer, durable journal and watermark, health, candle aggregation/history, public market WS and snapshot/replay tests. No external feed.
3. Auth and wallet: registration/login/session rotation, demo opening ledger, account/profile, reset eligibility/reset, ledger queries, concurrency and authorization tests.
4. Prediction core: immutable policy, quote admission, idempotent REST acceptance, atomic debit, lookup by key, pending history, failure-injection tests.
5. Settlement and account stream: recoverable heap, evidence selection, deterministic outcome, atomic credit, transactional outbox, private WebSocket replay, restart tests.
6. Integration: align frontend contracts, terminal/account/market flows, notifications and approved optional routes, admin read-only then audited policy management, security hardening.
7. Production readiness: observability, resource tuning, k6 load testing, long soak, backups and restore, deployment documentation, review outstanding source and infrastructure decisions.

For every phase: inspect existing files; implement the smallest coherent slice; write migrations and contract changes; test; report files changed, commands run, results and unresolved decisions. Do not start the next phase without instruction. Do not silently change stack or add distributed dependencies. Never claim tests passed unless actually executed. Update README/FRONTEND contracts when backend proposal is approved. Record architecture decisions in `docs/adr/`.

## 23. Decisions and open questions

Final market source (OTC/synthetic versus aggregate provider), licensing, supported instruments, quote cadence, exact payout/duration/stake limits, quote freshness/lateness, reset cooldown, retention, deployment region, peak concurrency and service recovery objectives remain open. PostgreSQL partitioning, Redis, NATS and binary protocol are deferred until profiling. The same-host PostgreSQL deployment and REST prediction command are intentional initial decisions inherited from README. Two logical WebSocket channels, pgx/v5, goose, token flow and proposed API extensions are implementation proposals; reconcile with existing code and shared contracts. No real payment integration, no cash withdrawal or simulated withdrawal transaction in current scope. All latency figures are unmeasured targets. The dummy feed is the only authorized provider until product approval.
