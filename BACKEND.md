# Backend API and delivery plan

The product uses fixed-expiry digital options contracts. The customer selects an instrument, direction, stake, and expiry. The server records the accepted reference quote and payout terms, then settles against the eligible quote under the contract's stored pricing policy. Funds are held and reconciled in a currency-specific ledger.

## Implemented routes

The paths below describe the checkout. The product API contract in the next section is the implementation target.

| Route | Access | Current behavior |
| --- | --- | --- |
| `GET /healthz`, `GET /readyz`, `GET /api/v1/status` | Public | Process and database readiness |
| `POST /api/v1/auth/demo` | Public | Resume the current session or open a new guest wallet with 10,000 virtual units |
| `GET /api/v1/instruments` | Public | Nine OTC pairs (EUR/USD, GBP/USD, USD/JPY, AUD/USD, USD/CAD, USD/CHF, NZD/USD, EUR/JPY and EUR/GBP) with payout settings, `source: synthetic_otc`, and `modelVersion: otc-v1` |
| `GET /api/v1/instruments/{id}/candles`, `GET /ws/market/{id}` | Public | Synthetic OTC candle history and live updates |
| `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout` | Session-aware | Password-based registration and cookie sessions. Registration credits virtual funds |
| `GET /api/v1/me`, `GET /ws/account` | Customer | Current profile and account snapshots |
| `DELETE /api/v1/me` | Registered customer | Confirm the current password, close the account, and revoke sessions. Admin history retains all records with a deleted status. |
| `GET /api/v1/auth/sessions`, `DELETE /api/v1/auth/sessions/{id}` | Customer | List active sessions and revoke an owned session. Public session IDs are separate from cookie token hashes |
| `GET /api/v1/wallet`, `GET /api/v1/wallet/transactions`, `POST /api/v1/wallet/reset` | Customer | Virtual ledger and reset |
| `GET /api/v1/predictions`, `GET /api/v1/predictions/{id}`, `POST /api/v1/predictions` | Customer | List and submit predictions using virtual funds |
| `POST /api/v1/admin/login` | Public | Verify administrator credentials. Five failures from one IP in 15 minutes block admin sign-in for 15 minutes. Regular sign-in applies the same limit to administrator accounts. |
| `GET /api/v1/admin/audit`, `PUT /api/v1/admin/instruments/{id}` | Admin | Read policy audit and change future market settings |
| `GET /api/v1/admin/exposure` | Admin | Open exposure by market with the platform result if every trade on one side wins, the ten largest open trades, and the top profitable customers over seven days |
| `GET /api/v1/admin/overview`, `GET /api/v1/admin/customers`, `POST /api/v1/admin/customers/{id}/restrictions`, `GET /api/v1/admin/customer-audit` | Admin | Operations dashboard (volume, platform result, liability, signups, active traders, 7-day series, top markets), paginated wallet reconciliation with name, join date and trade count, audited suspension and restoration |
| `POST /api/v1/admin/customers`, `DELETE /api/v1/admin/customers/{id}` | Admin | Create a customer without changing the administrator's session, or revoke customer access and retain financial records |
| `POST /api/v1/admin/customers/{id}/credit` | Admin | Credit virtual funds using a positive amount in minor units, a reason, and a request UUID that prevents duplicate credits |
| `GET /api/v1/admin/transactions`, `GET /api/v1/admin/trades`, `GET /api/v1/admin/actions` | Admin | Browse paginated wallet movements, trade transactions, and management activity. Filter by customer ID, email, and record type. Trades also support market filtering. |
| `GET /metrics` | Separate loopback listener when configured | Prometheus-format counters and gauges for API response time, settlement delay, open sockets, and pool usage |

## Synthetic OTC feed

`otc-v1` uses a per-symbol seed and UTC seconds to generate reproducible fixed-point quotes. The model combines slowly changing price anchors, alternating trend and range behavior, variation in volatility, and occasional bounded jumps with a decaying effect. Inputs are independent of customer accounts, stakes, and prediction direction. The generator is original and supplies synthetic prices for the development feed.

The candle endpoints aggregate the same one-second quotes used for prediction entry and expiry. Supported intervals are 1, 5, 10, 15, 30, 60, 120, 180, 300, 600, 900, 1800, 3600, 14400, and 86400 seconds (5s to 1d). Intervals above 300 seconds are served only on the smooth stream (`rate=2` in the terminal) and sample about 300 seconds per candle, so a daily chart costs the same to build as a five-minute one. REST responses include the last quote's stream sequence. WebSocket frames advance that sequence as quotes arrive, so the chart can reload history after a gap.

The OTC symbols have separate IDs. Their initial trading policies are inherited from their preceding symbols. Those preceding IDs remain readable for chart and prediction history, and open predictions settle against the original source. A future incompatible price model needs a distinct source identity or a stored version that the settlement engine can resolve.

Suspending a customer revokes their sessions and gates authenticated use. Previously accepted predictions still settle and post their ledger entries. Restoring access requires the customer to sign in again. Deleted accounts retain their email in admin history and free it for registration. A new account receives a new ID and wallet. Suspended accounts retain their email reservation.

## Required API surface

Paths below are relative to `/api/v1` except WebSockets. The live contract and cash wallet routes use distinct resources from the existing virtual wallet and prediction endpoints.

| Area | Required endpoints | Required behavior |
| --- | --- | --- |
| Authentication | `POST /auth/register`, `/auth/login`, `/auth/logout`, `/auth/email-verifications`, `/auth/email-verifications/confirm`, `/auth/password-resets`, `/auth/password-resets/confirm`, `/auth/mfa/enroll`, `/auth/mfa/verify`, `/auth/mfa/challenge`; `GET /auth/sessions`; `DELETE /auth/sessions/{id}` | Verify email, harden account recovery, revoke devices, and enforce step-up verification for sensitive actions |
| Customer | `GET /me`, `PATCH /me`, `POST /me/agreements`, `GET /me/eligibility`, `GET /me/limits`, `PUT /me/limits`, `POST /me/self-exclusions` | Record terms versions and enforce eligibility, jurisdiction, account status, and applicable customer limits on the server |
| Identity verification | `POST /identity/verifications`, `GET /identity/verifications/{id}`, `POST /webhooks/identity/{provider}` | Provider-hosted verification, signed callbacks, review states, and operator-controlled restricted accounts |
| Cash wallet | `GET /wallets`, `GET /wallets/{id}`, `GET /wallets/{id}/transactions`, `GET /wallets/{id}/statements` | Currency-specific available and reserved balances, consistent cursor pagination, and ledger-backed statements |
| Deposit | `GET /funding/deposit-methods`, `POST /funding/deposits`, `GET /funding/deposits`, `GET /funding/deposits/{id}`, `POST /webhooks/payments/{provider}` | Show verified method limits, create hosted checkout, and credit once after verified provider confirmation |
| Withdrawal | `GET /funding/withdrawal-methods`, `GET /funding/payout-destinations`, `POST /funding/payout-destinations`, `POST /funding/withdrawals`, `GET /funding/withdrawals`, `GET /funding/withdrawals/{id}`, `POST /funding/withdrawals/{id}/cancel` | Use provider tokens for destinations. Reserve available funds at request time. Consume or release the reserve once on terminal provider or review outcome |
| Market data | `GET /instruments`, `GET /instruments/{id}`, `GET /instruments/{id}/candles`, `GET /instruments/{id}/quote`, `GET /instruments/{id}/terms`, `GET /ws/market/{id}` | Licensed source ingestion with sequence, freshness, session, trading status, and payout schedule |
| Contracts | `POST /contracts`, `GET /contracts`, `GET /contracts/{id}`, `GET /ws/account` | Atomic stake debit, accepted terms, authoritative expiry and result, resumable account events |
| Support | `POST /support/tickets`, `GET /support/tickets`, `GET /support/tickets/{id}`, `POST /support/tickets/{id}/messages` | Customer-scoped tickets and support history |
| Operations | `GET /admin/customers`, `GET /admin/customers/{id}`, `POST /admin/customers/{id}/restrictions`, `GET /admin/identity-reviews`, `POST /admin/identity-reviews/{id}/decision`, `GET /admin/funding/reviews`, `POST /admin/funding/reviews/{id}/decision`, `GET /admin/reconciliation`, `GET /admin/audit`, `PUT /admin/instruments/{id}` | Role-based access, review workflow, exception queues, immutable audit records, and controlled changes to future terms |

## Payment gateway integration

Deposits and withdrawals are deferred until a gateway is selected. The proposed funding routes above are the integration boundary. The funding service will own transaction state, idempotency, and ledger posting. A gateway adapter will own hosted checkout, payout submission, and webhook verification. Cash funding will use its own currency-specific ledger. The current virtual wallet continues to serve synthetic OTC trading.

## Financial and trading invariants

- Store amount and currency together. Use integer minor units and double-entry postings. Reconcile provider movements and include auditable reversal entries for refunds or chargebacks.
- Require an idempotency key when creating a payment, withdrawal, or contract. Identical retries return the original resource. Reuse with a different payload returns a conflict. Store provider callback IDs uniquely, verify raw-body signatures, and match amounts, currency, and provider references before posting.
- A deposit moves from pending confirmation to credited, failed, or expired. A credited deposit can have a separately posted reversal. A withdrawal moves from reserved through review or processing to paid, failed, rejected, or canceled. Guard transitions against duplicate and out-of-order callbacks.
- The server selects entry and expiry quotes. Store the quote reference, timestamp, source identifier, price scale, accepted payout terms, and pricing policy version. Suspend acceptance when the source is stale or required eligibility checks are unavailable. The settlement policy must define the eligible expiry tick, tie, missing quote, and dispute handling.
- Commit ledger postings, state transitions, and account events atomically. Retry provider calls and event publication from an outbox. Require customer ownership on every private resource and dedicated privileges for every admin action.

## Implementation order

1. Configure launch jurisdictions, supported currencies, customer eligibility policy, and provider sandbox accounts. Select the licensed market data source and define its pricing and settlement terms.
2. Build account verification, recovery, eligibility and MFA. Add cash-wallet migrations, posting APIs, transactional outbox, and reconciliation queries. Prove balance invariants under concurrent writes.
3. Integrate sandbox identity and hosted deposits. Test duplicate, delayed, and out-of-order callbacks, mismatched amounts, reversals, and daily reconciliation.
4. Add payout destinations, withdrawal reserves, review, callbacks, and failure recovery. Test withdrawal versus contract acceptance on the same balance.
5. Ingest licensed quotes. Build live contract acceptance, settlement, and customer events. Test feed outages and restart recovery with persisted quote evidence.
6. Enable production coordinates after the operator confirms provider and market-data agreements, launch-market eligibility, and operational checks for money movement and customer protection.

Admin sign-in uses the socket peer IP by default. Behind a reverse proxy, set `TRUSTED_PROXY_CIDRS` to a comma-separated list of addresses or networks for trusted proxy hops that correctly set or append `X-Forwarded-For`. Forwarded addresses from untrusted peers are ignored.

### Early sales and double up

The virtual OTC service exposes `GET /api/v1/sale-quotes` for the signed-in customer's active trades. Values use ledger minor units and the instrument's stored price scale. Projected return is the total credit if the current price were the expiry price. Early-sale credit is a separate firm virtual offer. The simulator applies 32 preceding, non-overlapping price changes of the remaining horizon to the current price and averages the resulting contract credits, rounded to the nearest minor unit. Offers last up to three seconds. The final second is reserved for automatic expiry. A paused market cannot execute a new sale.

`POST /api/v1/predictions/{id}/sell` accepts the issued token. Successful closure persists the accepted quote, credits the wallet once, and records SOLD and the actual closure timestamp. Replaying the accepted token returns the original credit. A changed or expired offer requires fresh confirmation.

Double up submits a prediction with a new request key and the open parent ID. It uses the same instrument, direction, stake and duration, a fresh server entry, and the prevailing payout rate. Each child has its own expiry and ledger debit. Real-money accounts require a live execution and pricing integration before enabling either action.
