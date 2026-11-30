# Frontend pages and workflows

Build an original React terminal for customers trading fixed-expiry digital options. Use the existing frontend as a development starting point. Keep customer access, funding, quote status, and contract outcomes explicit throughout the flow.

## Current UI inventory

The checkout serves one page at `/`. Its terminal shows three synthetic OTC markets in candle and line views, with the feed identified on the chart. Login and registration open in a dialog, and wallet activity, predictions, and administrator policy controls are panels within the terminal. The wallet uses virtual funds. The Security tab lists signed-in sessions and allows other sessions to be revoked. The Administration tab adds operations counts, customer access controls, wallet reconciliation, and a customer audit alongside market policies. Standalone account and funding pages are listed in the target map below.

## Target page map

| Page | Access | Function |
| --- | --- | --- |
| `/` | Public | Original landing page with product, eligibility, risk and legal information, and routes into account creation and the terminal |
| `/login`, `/register` | Public | Login, registration, terms acceptance, and MFA challenge |
| `/verify-email`, `/forgot-password`, `/reset-password` | Public or token-gated | Verification and account recovery with invalid, expired and reused token states |
| `/trade` | Customer | Instrument search, live chart and connection state, expiry and stake controls, server-confirmed contract terms, and open positions |
| `/trades`, `/trades/:id` | Customer | Paginated contract history, accepted terms, entry and expiry quotes, and settlement result |
| `/wallet`, `/wallet/transactions` | Customer | Available and reserved balances by currency, transaction history, and statements |
| `/wallet/deposit`, `/wallet/deposit/:id` | Eligible customer | Method and amount selection, hosted checkout, and provider-confirmed status |
| `/wallet/withdraw`, `/wallet/withdraw/:id` | Eligible customer | Destination and amount selection, step-up authentication, review, cancellation, and payment status |
| `/account/profile`, `/account/security`, `/account/verification`, `/account/limits` | Customer | Profile, sessions and MFA, identity verification, limits, and eligibility status |
| `/support`, `/support/:id` | Customer | Help and ticket history |
| `/legal/:document` | Public | Operator terms, privacy, risk disclosure, and policies |
| `/admin/customers`, `/admin/funding`, `/admin/markets`, `/admin/audit` | Authorized staff | Customer reviews, funding exception queues, future market terms, and audit history |

## Flow acceptance checks

- Registration leads to verification, then displays eligibility and funding requirements. Verify expired links, password recovery, session expiry, and MFA.
- Deposit status follows the server response. Test checkout cancellation, pending confirmation, eventual credit, failed payment, and reversal. Keep payment details on the provider-hosted page.
- Withdrawal displays fees, currency, and available balance before confirmation. Test reserve visibility, review, failure, cancellation, and completion.
- Trading disables submission when server eligibility, market freshness, or balance is invalid. Show the accepted quote, stake, payout, and expiry from the server response. Show settlement once the server confirms it and recover account state after reconnect.
- Test direct navigation and refresh for each route, access controls for customer and staff pages, keyboard flow, mobile layout, and loading, empty, offline, and error states.
