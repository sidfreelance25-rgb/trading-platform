# Frontend Product & Implementation Specification

**Project:** Real-Time Digital Options Simulator  
**Audience:** Codex, frontend engineers, UI/UX designers and QA  
**Companion:** `README.md` (architecture, backend contracts and settlement policy)  
**Scope:** Production-quality Quotex-inspired experience with virtual funds and dummy market data.

## 1. Product direction and constraints

Build a responsive, premium digital-options trading terminal, not a conventional stock portfolio or a generic dashboard. Users select an instrument, set a virtual stake and expiration, submit an UP/DOWN prediction and receive the result at expiry. The primary experience is the chart, with minimal distractions and fast interaction. Use original branding, visual assets and component styling; do not copy proprietary assets or impersonate Quotex.

The current release is demo-only. Every balance and transaction must be clearly marked virtual and non-redeemable. The requested deposit and withdrawal screens are included as **virtual funding and simulated withdrawal** flows, not real payment functionality. The existing README only authorizes wallet reset; virtual top-up and simulated withdrawal require explicit product approval and backend contract additions. Until approved, show an informational demo funding page linking to reset, and an unavailable withdrawal page. Do not collect bank details, card details, payment credentials or identity documents. No payment SDKs, real-money mode, referral cash incentives or redeemable rewards. Do not create frontend-only authoritative wallet balances. Future funding integrations are deliberately out of scope.

Use dummy market data behind a replaceable provider. Do not implement or select an OTC algorithm or external market provider in this frontend phase. Display simulated-market labels; never represent simulated data as genuine live forex.

## 2. Frontend technology stack

| Technology | Responsibility |
|---|---|
| React + TypeScript (strict) | Application and reusable components |
| Vite | Development server, bundling and code splitting |
| React Router | Nested layouts, navigation and route guards |
| Tailwind CSS + CSS variables | Responsive design tokens and styling |
| Radix UI | Accessible popovers, dialogs, menus, tabs and tooltips |
| Motion + CSS transitions | Restrained animations outside the chart |
| TradingView Lightweight Charts | Candlestick, line and area views |
| Canvas/chart primitives | Entry markers, expiry lines and trading overlays |
| Native WebSocket | Market and authenticated account streams |
| Zustand | Selected instrument, layout preferences and draft controls |
| TanStack Query | REST snapshots, history, mutations and cache invalidation |
| React Hook Form + Zod | Forms and client-side schema validation |
| requestAnimationFrame | Frame-aligned chart drawing and visual interpolation |
| Web Workers | Indicator calculations only if profiling justifies them |
| Lucide icons | Consistent interface iconography |
| Vitest + Testing Library + MSW | Unit, component and mock API tests |
| Playwright + axe | End-to-end, responsive and accessibility checks |
| ESLint + Prettier | Static checks and formatting |

Use pnpm and a committed lockfile; choose compatible stable releases when scaffolding. Verify chart library API and attribution requirements against the installed version. Avoid chart wrappers that recreate series on each render, large UI kits, unnecessary animation libraries and a second global state framework. Go API remains authoritative. Frontend must never connect directly to PostgreSQL, Redis or a data vendor.

## 3. Information architecture and routes

| Route | Page | Access | Release |
|---|---|---|---|
| `/` | Product landing page | Public | P1 |
| `/login` | Sign in | Guest | P1 |
| `/register` | Create demo account | Guest | P1 |
| `/forgot-password` | Request password reset | Guest | P2 |
| `/reset-password` | Set new password | Guest with token | P2 |
| `/verify-email` | Email verification status | Public/token | P2 |
| `/terminal` | Main trading terminal | Authenticated | P1 |
| `/markets` | Instrument explorer | Authenticated | P1 |
| `/predictions` | Open and completed predictions | Authenticated | P1 |
| `/predictions/:id` | Prediction details | Owner | P1 |
| `/wallet` | Demo balance and ledger overview | Authenticated | P1 |
| `/wallet/deposit` | Demo funding / reset | Authenticated | P1 |
| `/wallet/withdraw` | Withdrawal unavailable; optional simulated flow | Authenticated | P1 shell |
| `/wallet/transactions` | Wallet ledger | Authenticated | P1 |
| `/wallet/transactions/:id` | Transaction receipt | Owner | P2 |
| `/profile` | Profile and preferences | Authenticated | P2 |
| `/settings/security` | Password and sessions | Authenticated | P2 |
| `/settings/appearance` | Theme, chart and motion preferences | Authenticated | P2 |
| `/notifications` | Account and system notifications | Authenticated | P2 |
| `/help` | Help center and FAQs | Public | P2 |
| `/support` | Support form and ticket history | Authenticated | P3 |
| `/legal/terms`, `/legal/privacy`, `/legal/simulation` | Policies and demo disclosures | Public | P1 |
| `/status` | Service/market availability | Public | P2 |
| `*` | 404 / recovery | Public | P1 |

P1 = core release; P2 = completeness; P3 = optional expansion. Backend-dependent P2/P3 features must remain disabled or explicitly unavailable until implemented. No dead links or fake success. Admin routes should be in a separately lazy-loaded restricted shell, preferably an independently deployed frontend when warranted.

### Navigation rules

Desktop authenticated shell: compact top account bar, left icon rail, central workspace and contextual panels. Main destinations: Trade, Markets, Predictions, Wallet, Settings and Help. Mobile: top balance/account controls, bottom navigation for Trade, Markets, Activity, Wallet and More. Terminal remains the default authenticated destination. Preserve selected instrument, interval and harmless display preferences on navigation; do not persist credentials or unsubmitted stakes across accounts. Restore only validated internal redirect paths after login. Guest users accessing private pages go to login. A real server 401 initiates one refresh attempt or session termination; a 403 shows forbidden state, not a redirect loop.

## 4. Visual design system

Use an original dark-first visual language, compact financial typography, clean lines, subtle borders and strong price contrast. Avoid excessive glassmorphism, gradients, giant headings and heavy shadows. The chart must occupy the largest usable area. Suggested initial tokens (not final brand decisions):

| Token | Dark value | Purpose |
|---|---|---|
| `--bg` | #0D1119 | Page background |
| `--surface` | #151C28 | Panels |
| `--surface-raised` | #1C2635 | Menus and cards |
| `--border` | #303C4D | Separators |
| `--text` | #F1F5F9 | Main text |
| `--muted` | #A1AEC0 | Secondary text |
| `--accent` | #5B8CFF | Navigation and focus |
| `--up` | #22C58B | Up/positive |
| `--down` | #F05D70 | Down/negative |
| `--warning` | #F5BC57 | Stale/attention |

Validate contrast for every text/background pair; do not rely solely on green/red. Use arrow icons and labels for direction. Use Inter or system sans with tabular numerals for prices, balance and countdowns. Prefer local fonts or system fallbacks; avoid external font dependency on the critical path. Use 4px spacing base, consistent 6–12px radii, 14px base terminal typography, 12–13px dense metadata, and 16px minimum mobile form input text. Use at least 44px touch targets for critical controls. Support keyboard focus, reduced motion, safe areas and high-DPI displays. Light theme is optional after dark-theme parity.

Motion: 100–180ms control feedback, 180–250ms panels, no long loading animations; respect reduced-motion preferences. Never animate or fabricate authoritative balances, prices or outcomes to mislead the user. Keep skeletons layout-stable and avoid flashing content.

## 5. Public and authentication pages

### Landing page `/`
- Header with original logo, platform overview, Help, Login and Create demo account.
- Hero with clear product description and demo-only disclosure, terminal preview and CTA.
- Sections: how fixed-time predictions work, platform capabilities, simulated markets, FAQ and footer policies.
- No promises of returns, profit claims, fabricated testimonials, fake user counts or pressure tactics. Preview chart must be labelled illustrative.
- Responsive layout, lightweight media, keyboard-accessible navigation and appropriate metadata.

### Login `/login`
- Email, password, show/hide password, submit, forgot password and register link.
- Accessible form labels; browser autofill and password manager compatibility.
- Handle invalid credentials with generic error, rate limit, unavailable network, expired session and disabled account.
- Disable duplicate submissions while pending; redirect to intended private page or `/terminal` after authenticated session is confirmed.
- Optional remember-me only if backend defines session-duration policy. Never store passwords or refresh tokens in localStorage.

### Registration `/register`
- Email, password, confirm password, explicit policy acceptance; optional display name only if backend supports it.
- Password guidance, validation, duplicate email handling without unnecessary account enumeration.
- On success initialize account via backend, load authoritative demo balance and open verification or terminal according to backend policy. Default starting balance is 10,000 virtual units, configurable by backend.
- No country, phone, KYC or payment details required for initial demo unless a separately approved legal requirement applies.

### Recovery and verification
- Forgot-password: submit email, generic acknowledgement regardless of account existence, return to login.
- Reset-password: validate token through backend, new password/confirmation, expired or used token states, successful reset and login link.
- Verify-email: pending, success, expired token, resend with cooldown, change email if supported.
- These pages require real backend capabilities; use fixtures in development only. Do not simulate successful email sending in production.

## 6. Trading terminal — primary product surface

### Desktop layout

```text
+-----------------------------------------------------------------------+
| Logo | Connection | Demo balance | Demo funding | Notifications | User |
+------+----------------------------------------------+-----------------+
| Rail | Instrument tabs / Search assets              | Prediction form |
|      | Chart toolbar: type / interval / tools       | Expiry          |
|      |                                              | Virtual amount  |
|      |          LIVE CHART                          | Payout          |
|      |   Price / entry / expiry / countdown         | UP / DOWN       |
|      |                                              | Feed status     |
|      +----------------------------------------------+-----------------+
|      | Open predictions / History / Details                          |
+------+----------------------------------------------------------------+
```

Desktop: left rail 48–64px, right prediction panel approximately 250–320px, central chart flexible, bottom activity drawer collapsible/resizable. At narrower desktop widths collapse labels and secondary panels before shrinking chart excessively. Avoid fixed pixel assumptions for the center. Persist safe layout preferences. Fullscreen chart hides nonessential panels but provides obvious exit and access to open predictions.

### Mobile layout

```text
+-----------------------------+
| Menu | DEMO balance | User  |
| Instrument selector         |
| Compact chart toolbar       |
|                             |
|          LIVE CHART         |
|                             |
| Open predictions summary    |
| Expiry      Virtual amount  |
| Potential return            |
| UP button     DOWN button   |
| Trade Markets Activity More |
+-----------------------------+
```

Use `dvh`, safe-area insets and scrollable sheets for instrument selection, expiry, amount and settings. On portrait phones, chart height should adapt to available viewport; use a sticky action area only when it does not hide essential chart content. Test keyboard open, rotation, small screens, touch zoom/pan and browser toolbar resizing. No horizontal page scrolling at 320 CSS px. Use responsive layout breakpoints around 640, 1024 and 1280px as provisional starting points, then tune using content and real-device tests.

### Account header
- Original logo, DEMO badge, authoritative balance with tabular numbers, virtual funding shortcut, connection indicator, notification count and account menu.
- Account menu: profile, security, wallet, help, logout. Only DEMO account exists; no real account toggle.
- Display `V$` or another consistent clearly virtual unit (backend-defined); never imply money can be redeemed.
- Distinguish initial loading, available balance, stale balance and account unavailable. Do not display fabricated balance while loading.

### Instrument tabs and picker
- Current instrument symbol, display name, simulated badge, current payout and availability; tabs for recently opened instruments.
- Search symbol/name, categories (simulated forex-like, crypto-like or other configured assets), favorites, recent instruments and availability filters.
- Show price, change if provided by backend, payout for selected duration, market status and source type. Unknown fields use an em dash; do not invent values.
- Virtualized results only if list size warrants it. Keyboard navigation and mobile sheet. Preserve selected tab and favorites; cap open tabs (provisional 6 desktop, 3 mobile visible with overflow).
- Switching assets cancels stale history requests, changes subscription, clears old chart data and waits for correct snapshot. Never show previous symbol prices under new label. Existing predictions on other instruments remain visible in activity.

### Chart toolbar and controls
- Chart types: candles and line in P1; area optional.
- Intervals: 1s, 5s, 15s, 30s, 1m, 5m as supported by backend. Candle interval is independent of prediction expiration.
- Zoom in/out, pan, reset view, return to live, fullscreen, crosshair, OHLC tooltip, price/time axes and current price marker.
- Historical pagination when scrolling left; maintain viewport anchor, prevent duplicate requests and show history boundary.
- Optional P2: SMA/EMA/RSI, trend lines, horizontal lines and removable drawing tools. Indicators are informational, not prediction recommendations.
- Save chart preferences locally per device; drawings are keyed by instrument and interval if implemented.

### Prediction panel
- Direction actions UP and DOWN, labelled with arrows and accessible names.
- Expiry selector: supported durations returned by backend (illustrative 15s, 30s, 1m, 2m, 5m). Do not hardcode contract eligibility.
- Amount input: virtual stake, increment/decrement, preset amounts, backend min/max/step; use integer minor units, no float-based financial calculation.
- Show payout percentage, potential profit and total return separately. Example at 85% and stake 100 virtual units: profit 85, total winning credit 185. Loss: stake lost; tie/void: stake refunded according to README policy.
- Payout quote and validity are backend-controlled. Never silently accept changed payout or duration; refresh and require confirmation if materially changed.
- Show clear disabled reasons: disconnected, stale feed, closed/paused instrument, insufficient funds, invalid amount, unauthenticated, pending state or unavailable contract.
- Submit via REST `POST /api/v1/predictions` with idempotency key initially. Generate a unique key per intentional action; retry the same action with the same key after uncertainty. Do not issue duplicate requests on double-click.
- Immediate local button feedback, then pending status; accepted marker only after committed server acknowledgement. Never invent an entry price, success or balance update.
- Timeout: show “Checking prediction status”, reconcile by request key or account snapshot, avoid suggesting the user resubmit a new prediction until resolved.
- No automatic betting, forced repeat prediction, countdown pressure or default stake escalation.

### Active predictions and chart overlays
- Show entry price, direction, stake, locked payout, expiry time, remaining time and status.
- Entry horizontal line/marker, expiration vertical line, label and optional current in/out-of-the-money indicator; clearly provisional until server settles.
- Multiple simultaneous positions use collision-aware labels, compact grouping and selected-position highlight. Show only current instrument overlays; other instruments remain in the list.
- Expiration countdown computed from server time offset and absolute expiry timestamp. At zero show “Settling…” until authoritative result. Never calculate final result in the browser.
- Settlement notification: won, lost, draw or void/refund; show credited virtual amount, entry/exit price and result time. Respect reduced motion and sound preferences; audio off by default. No confetti or loss-chasing prompts.

### Activity drawer
- Tabs: Open, Completed, All; counts, filters, sort and pagination.
- Desktop rows: instrument, direction, stake, entry, expiry, exit, result and net P/L. Mobile cards show compact essentials with expandable details.
- Empty open list, no history, partial sync and loading states. Clicking a row opens detail panel and highlights associated chart marker if history available.

## 7. Markets and prediction history pages

### Markets `/markets`
Full instrument catalog with search, favorites, category filters, availability, price and duration-specific payout. Clicking an eligible instrument navigates to terminal with instrument ID; paused instruments open read-only status or show disabled reason. Update only visible subscribed quotes; do not subscribe to all assets by default. Source type and simulated label always visible.

### Predictions `/predictions`
Open/completed tabs; date range, instrument, direction and outcome filters; cursor pagination; server-derived totals if supported. Summary: total virtual stake, net virtual P/L, win/loss/draw counts. Avoid misleading percentages when sample size is small; no strategy recommendations. Detail route includes prediction ID, virtual account, policy version, accepted/expiry/settlement times, source/instrument, entry/exit, locked payout, ledger effect and status. Show refund reason or missing quote reason where provided. Access must be owner-checked server-side. CSV export optional and requires approved backend endpoint; no other users' data.

## 8. Wallet, deposit and withdrawal

### Wallet overview `/wallet`
- Clearly marked DEMO wallet; available virtual balance, open stakes (informational), total demo credits/debits and recent activity.
- Distinguish available balance from locked/committed stakes to avoid double subtraction. Use backend-defined accounting semantics; do not infer balance from incomplete paginated ledger.
- Actions: Add demo funds/Reset demo balance, Transactions and Withdrawal information.
- Display immutable ledger entries: initial demo credit, stake debit, winning credit, refund, reset adjustment, and approved simulated funding events only.

### Deposit / add demo funds `/wallet/deposit`
Current authorized behavior: explain no real deposits; show reset-to-configured-balance action. Fetch eligibility and target from backend, show current and resulting balance, confirmation dialog and restrictions (README default: no reset while predictions are open). Call `POST /api/v1/wallet/reset`; refresh wallet and ledger after success; show error or eligibility conflict without local balance mutation.

Optional later demo-only top-up if explicitly approved: amount presets, custom virtual amount, limits, confirmation, idempotent server credit and receipt. Label “Add virtual funds — no payment required.” Backend must define cooldown/limits, ledger type and authorization before enabling. No fake bank/payment-provider screens or QR codes.

### Withdrawal `/wallet/withdraw`
Initial state: clearly explain virtual balances cannot be withdrawn or converted to money. No payment methods, destination accounts, KYC, fees, bank fields or operational withdrawal button. Optional approved simulated redemption exercise would debit virtual units to a non-redeemable simulation destination, with limits, confirmation, idempotency, status and ledger receipt; never imply a real payout. Do not implement this extension without approval.

### Transactions `/wallet/transactions`
- Paginated transaction history with type/status/date filters, signed virtual amounts, timestamp, reference and resulting balance if provided.
- Receipt/detail: ID, ledger type, associated prediction, amount, currency unit, status, created time and immutable reference. Copy reference via accessible button.
- Reset/top-up errors, duplicate request, offline state and account lock are explicit. All accounting writes use server endpoints. Use decimal strings/integer minor units on wire as contract defines; avoid JS precision loss beyond safe integer range.

## 9. Profile, settings and notifications

Profile: display name, email, avatar initials, account creation date and demo status. Edit only supported fields; use explicit save, pending, field errors and cancellation. Email change needs verification if enabled. Do not request unnecessary personal data.

Security: change password, list active sessions, revoke session(s), logout and optional MFA enrollment after backend support. Require recent authentication where policy requires it. Show device/session data only if actually supplied; don't invent locations. Clear private query caches, stores, subscriptions and session state on logout or account switch.

Appearance: dark/light preference (light optional), chart type, default interval, timezone display, reduced motion, optional sound (off by default), language placeholder only if localization implemented. Local preferences can be persisted with a versioned schema; backend sync optional. Respect system accessibility preferences.

Notifications: prediction results, wallet changes, security events and service notices. Read/unread state, mark read, pagination and deep links. Toasts must be deduplicated and accessible; critical errors remain visible until resolved. In-app notifications first; browser push/email optional and consent-based after integration.

## 10. Help, legal and system pages

Help center: explain demo funds, UP/DOWN, candle intervals vs expiry, locked payout, ties, voids, connection loss and simulated vs external data. Support page (optional): subject/category, message, ticket status and replies if backend exists; no fake submission. Legal pages use owner-approved text, distinguish simulator from investment service and explain privacy/data handling. Status page reports real API/market health if available; do not display fabricated uptime. Include 404, 403, maintenance, offline and fatal-error recovery screens with safe navigation and retry controls.

## 11. Admin frontend scope

Build after user terminal works. Restricted admin shell: `/admin`, `/admin/users`, `/admin/instruments`, `/admin/payouts`, `/admin/demo-settings`, `/admin/predictions`, `/admin/ledger`, `/admin/audit`, `/admin/system`.

| Page | Function |
|---|---|
| Dashboard | Actual counts, feed health, settlement backlog, incidents |
| Users | Search/filter, account status, read-only details, audited suspend/restore |
| Instruments | Catalog, display metadata, availability and scheduled changes |
| Payout policies | Versioned future-effective payout/duration/limit configuration |
| Demo settings | Configured initial/reset balance and eligibility rules |
| Predictions | Read-only prediction and settlement inspection |
| Ledger | Read-only accounting entries and reconciliation status |
| Audit logs | Actor/action/time filters, immutable records |
| System | Connection health, worker/queue status, links to authorized monitoring |

All mutations require backend role checks, confirmation and audit records. Admin cannot edit prices, steer outcomes, alter completed predictions, rewrite ledger entries or change accepted contract terms. Avoid exposing secrets, infrastructure credentials or unrestricted private data. Require MFA for privileged production users per README.

## 12. Client data architecture

```mermaid
flowchart LR
  ROUTER[React Router] --> UI[React UI]
  UI --> Q[TanStack Query / REST]
  UI --> Z[Zustand UI preferences]
  Q --> API[Go API]
  API --> DB[(Private PostgreSQL)]
  WS[Native WebSocket manager] --> BUFFER[Bounded market buffer]
  BUFFER --> CHART[Imperative chart adapter / Canvas]
  WS --> EVENTS[Account event reconciler]
  EVENTS --> Q
  UI --> CHART
```

- TanStack Query owns REST server state: account, ledger, instruments, predictions, historical candles, notification metadata. Query keys include account/instrument/interval and filters. Invalidate or patch only when versioned events justify it. Never duplicate authoritative wallet state across stores.
- Zustand owns UI preferences and ephemeral draft: selected asset, tabs, toolbar, amount text, selected duration, panel layout. Use narrow selectors and avoid writing every tick into a global store.
- Dedicated market buffer owns streaming snapshots/deltas and sequence tracking, outside React render state; keep bounded ring buffers per subscribed instrument/interval. Chart adapter consumes this data imperatively.
- Use account event versions/IDs, deduplication and snapshot recovery. Discard events for stale connection/account generations. Cancel obsolete fetches. Clear private caches on logout.
- Mock mode uses MSW and a deterministic dummy stream adapter for local visual work; production build must not enable mock account transactions or substitute fake data on API failure.

## 13. Real-time protocol and chart synchronization

Follow README event names and versioned schemas. Use separate logical channels (market vs private account); physical sockets may be separate if tests show benefit. Market data can be coalesced for display; account events cannot be silently dropped.

| Flow | Client behavior |
|---|---|
| Connect | Authenticate private stream using approved session/ticket; validate handshake, subscribe only relevant instruments |
| Snapshot | Initialize chart and record sequence; buffer deltas received during snapshot |
| Tick/candle | Apply ordered events; deduplicate; reject wrong instrument/source/generation |
| Sequence gap | Mark chart resyncing, fetch fresh snapshot, replay valid newer deltas |
| Status | Show connected, reconnecting, stale, paused or offline; disable prediction when invalid |
| Reconnect | Exponential backoff with jitter, resubscribe, reconcile account snapshots and active predictions |
| Slow consumer | Bound queue, coalesce display updates without losing candle high/low semantics; request snapshot if overflow |
| Logout | Close private stream and remove handlers, clear buffers and credentials |

History bootstrap: subscribe/buffer, load server snapshot/history with sequence boundary, merge ordered deltas, render; use backend-defined ordering and candle timestamps. Never construct OHLC from an incomplete downsampled stream if server candles exist. Handle gaps and source changes explicitly. On visibility change, pause unnecessary visual work and resync on return.

Clock: derive offset using server.time and measured round-trip samples; use monotonic browser clock between syncs; resync after reconnect/sleep. Countdown uses absolute backend expiry and cannot authorize settlement. Display interpolation may smooth marker movement but must never alter real tick values, OHLC, entry or exit. If displaying an interpolated marker, distinguish it from the authoritative numeric quote.

## 14. API integration and state contracts

Use README endpoints as baseline. Generate or maintain shared TypeScript schemas from versioned OpenAPI/event contracts. Parse responses at boundaries; standard errors include code, message, request ID and field details where appropriate. Avoid coupling UI to raw database schema.

| Endpoint (prefix `/api/v1`) | Consumer |
|---|---|
| POST `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | Auth pages/session |
| GET `/me` | App bootstrap/profile |
| GET `/instruments` | Picker and markets |
| GET `/instruments/{id}/candles` | Chart history |
| GET `/wallet`, `/wallet/transactions` | Wallet and ledger |
| POST `/wallet/reset` | Demo funding |
| POST `/predictions` | UP/DOWN submission |
| GET `/predictions`, `/predictions/{id}` | Activity and details |

Contract extensions requiring backend agreement: instrument duration-specific payout/limits, snapshot sequence watermark, lookup by idempotency key, reset eligibility, password recovery/email verification, profile update, session management, notification endpoints, status, support, transaction detail and admin endpoints. Do not assume these already exist. UI fixtures may model them for design/testing, but feature flag unavailable production actions. Use same-origin `/api` and `/ws` behind Nginx where practical.

Prediction states: `idle → submitting → accepted/open → settling → won/lost/draw/void`; `submitting → rejected` or `unknown → reconciled`. These UI names are mapped to actual backend statuses, not independent business logic. Never let late events revert final states. Wallet mutations acknowledge after server commit. Use server UTC timestamps and format display in user preference timezone.

## 15. Frontend performance engineering

Primary goals: fast first usable terminal, low-latency feedback and smooth charts even on modest Android devices. These are acceptance targets, not achieved benchmark results.

| Metric | Provisional target / test condition |
|---|---|
| Chart rendering | Target 60 FPS on representative 60Hz devices; measure frame time and dropped frames |
| Local action feedback | Under 50ms for button feedback, excluding server acknowledgement |
| Prediction acknowledgement | p95 under 150ms on suitable network and agreed backend workload |
| Initial terminal usable | Under 1.5s on warm cache/good network; document cold-load separately |
| INP / LCP / CLS | Aim ≤200ms / ≤2.5s / ≤0.1 at p75 where applicable |
| Market message handling | Avoid long tasks and unbounded queues; measure receive-to-draw latency |
| Memory | Stable in extended session, repeated symbol switching and reconnect tests |

Implementation: update chart series directly, schedule at most one drawing pass per animation frame, keep authoritative data separate from interpolation, memoize heavy derived views, lazy-load nonterminal routes/admin/indicators, use stable React keys, resize with ResizeObserver, clean up chart subscriptions/workers/listeners, cache historical pages with bounds, virtualize large lists when necessary, avoid serial API waterfalls, prefetch selected asset after authentication, and serve compressed hashed static assets with immutable cache headers. Do not cache private responses in a shared CDN. Prefer CSS transform/opacity for UI motion; do not animate all chart DOM elements. Use React profiler, browser Performance panel, Lighthouse and real-device profiling. Measure on production builds, not dev mode. Test with 1/10/30 updates per second and sustained sessions; do not assume frame rate from server tick rate.

## 16. Security, accessibility and resilience

Use secure HttpOnly SameSite cookies for refresh/session if supported by backend, short-lived access credentials in memory as appropriate, CSRF protection for cookie-authenticated mutations, origin validation and strict CORS. Never place long-lived credentials in query strings, localStorage or logs. Sanitize untrusted text, avoid unsafe HTML, implement CSP compatible with chart assets, and redact secrets/PII from telemetry. Route guards are UX only, not authorization. Handle 401/403/409/422/429/5xx distinctly. Disable submit only when necessary, preserve safe draft values after recoverable errors. No silent automatic retries of non-idempotent writes.

Accessibility target WCAG 2.2 AA: keyboard navigation, focus restoration, labelled inputs, accessible dialogs, visible focus, contrast, non-color status cues, live regions for important account updates (not every tick), textual current price/OHLC summary for Canvas, touch target sizing and reduced motion. Avoid flashing content. Support zoom and screen reader navigation.

Every data-driven page must specify loading, empty, error, offline/stale and success states. Terminal remains viewable with last known chart clearly marked stale; disable new predictions when server health is invalid. Never fabricate a price, wallet balance or prediction result to fill unavailable data.

## 17. Repository layout

```text
frontend/
  src/
    app/                 # router, providers, auth bootstrap, shells
    pages/               # route entry points
    features/
      auth/
      terminal/
      markets/
      predictions/
      wallet/
      profile/
      notifications/
      support/
      admin/
    components/
      ui/                # buttons, inputs, sheets, dialogs, tables
      layout/
      feedback/
    charts/              # adapter, primitives, buffers, indicators
    api/                 # HTTP client, schemas, query keys
    ws/                  # connection manager, protocol, resync
    stores/              # UI-only Zustand stores
    hooks/
    workers/
    lib/                 # money, time, validation, formatting
    styles/              # tokens and global CSS
    mocks/               # development-only fixtures
    tests/
  public/
  e2e/
  package.json
  vite.config.ts
  tsconfig.json
  .env.example
```

Keep feature components colocated. Avoid giant terminal component, cyclic dependencies, arbitrary shared utility dumping and unnecessary abstractions. Use environment validation; public frontend configuration contains no secrets. Document `pnpm install`, `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:e2e` scripts when implemented.

## 18. Implementation order for Codex

1. Inspect repository and README; scaffold frontend, route map, design tokens, shared UI components, layouts and testing tools. Build desktop/mobile shell and public/auth screens using fixtures.
2. Build terminal chart adapter, mock market stream, instrument picker, toolbar, responsive prediction panel, overlays and activity drawer. Prove stable rendering before adding indicators.
3. Integrate actual auth and market REST/WebSocket; implement snapshot/reconnect/clock sync; replace fixtures where backend is ready.
4. Integrate prediction creation, committed acknowledgement, settlement events and wallet reconciliation. Test idempotency and uncertain outcomes.
5. Build wallet, deposit/reset, withdrawal informational page, transaction history, markets and predictions pages. Do not add real funding endpoints.
6. Complete profile, security, notifications, legal/help/error pages and approved backend-dependent features.
7. Build restricted admin UI and audit workflows. Add optional indicators and drawing tools only after core performance is validated.
8. Run accessibility, responsive, security, real-device, long-session and load tests; fix issues before declaring production readiness.

## 19. Acceptance test matrix

| Scenario | Required outcome |
|---|---|
| Register/login/logout and session expiry | Correct guards, no leaked private state, no fake auth |
| Desktop/mobile at 320–1920 CSS px | Usable layout, no unwanted overflow, visible actions |
| Switch asset rapidly | Correct chart/label, no stale ticks or history crossover |
| Change candle interval | Correct server-aligned candles, unchanged contract expiry |
| Chart pan/zoom/history | Stable viewport and deduplicated pagination |
| Duplicate clicks / network retry | One intentional prediction and one debit |
| Insufficient funds / stale feed | Clear rejection, no speculative wallet change |
| Expiry while offline | Reconnect displays server result and correct ledger |
| Tie, void, win, loss | Correct server-defined display and virtual credit |
| Reset with open predictions | Blocked according to backend policy |
| Deposit/withdraw route | Demo disclosure, no payment details or real-money actions |
| Account switch/logout | No other account's data in cache or stream |
| WS gap/reconnect storm | Resync, bounded memory, no stale execution |
| Admin direct route/API access | Unauthorized users denied server-side |
| Long session / repeated navigation | No listener, timer, chart or memory leaks |
| Keyboard/reduced-motion/screen reader | Accessible controls and meaningful status |

Run component tests for currency parsing, countdown, state transitions, event deduplication and chart adapter. Playwright covers full demo journey from registration to prediction settlement and ledger verification. Backend concurrency and crash tests remain in README; browser fixtures cannot prove backend financial correctness. Capture screenshots at desktop, tablet and mobile sizes, inspect visual hierarchy and report measured metrics.

## 20. Instructions and open decisions

Read `README.md` and this specification before implementation. Preserve Go backend boundaries and shared contracts. This file expands frontend scope but does not override backend settlement, market data or wallet safety policy. Use original design and build actual interactive components, not a static mockup. Do not fabricate completion or performance claims. Keep production feature flags off for unavailable capabilities. Update documentation with route/API changes and test results. Start with frontend foundation and terminal prototype; proceed incrementally according to explicit implementation instruction.

Open decisions: final brand/name, logo, exact colors and typography, asset list, expiry/stake limits, payout policy, final market source, supported locale/timezone, optional light theme, email/recovery support, optional virtual top-up or simulated withdrawal, deployment region and load-test workload. Suggested route names, dimensions, libraries beyond the README and UI tokens are provisional implementation choices. No real-money integration is authorized.
