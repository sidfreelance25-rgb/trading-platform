# Frontend pages and workflows

## Design plan and research

1. Use the supplied terminal references to prioritize the active pair, chart, order ticket and current balance. Keep pair switching within reach of the chart. Stack the ticket below it on narrow screens.
2. Give visitors a choice between a browser-session demo and a registered account. Make each entry point a directly addressable page. Use persistent field labels and password autocomplete on the forms. [W3C WAI form labels](https://www.w3.org/WAI/tutorials/forms/labels/)
3. Use the same server catalog for market discovery, quick pair switching and order entry. Source the landing chart from the candle history endpoint and label its interval. Source terminal prices from the streaming API.
4. Exercise guest entry, account creation, session persistence, order settlement and wallet history in Chromium. Check direct navigation and narrow viewports.

## Delivered pages

| Route | Experience |
| --- | --- |
| `/` | Market preview, pair directory, account creation and **Try demo now** |
| `/login`, `/register` | Dedicated forms with password visibility, validation and server errors |
| `/trade` | Streaming terminal, 41 synthetic OTC currency pairs, order ticket, predictions and wallet activity. Staff can access the existing administration panel. |
| `/profile` | Account identity, virtual wallet balance, active sessions and sign-out |

Demo entry creates a server-backed guest wallet with 10,000 virtual units. Returning with a valid session resumes that wallet. Guest access lasts for the session. Registration creates a separate account.

## Longer-term product roadmap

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
