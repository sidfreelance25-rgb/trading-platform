import { useEffect, useState } from 'react'
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Clock3, Coins, CreditCard, Landmark, LockKeyhole, Wallet, type LucideIcon } from 'lucide-react'
import { Brand } from './Pages'
import { api, APIError, errorText, units, type Account } from './api'
import './funding.css'

const methods = [
  { name: 'Bank transfer', category: 'Bank & card', icon: Landmark },
  { name: 'Debit or credit card', category: 'Bank & card', icon: CreditCard },
  { name: 'UPI', category: 'Digital wallets', icon: ArrowRight },
  { name: 'Digital wallet', category: 'Digital wallets', icon: Wallet },
  { name: 'Stablecoins', category: 'Digital assets', icon: Coins },
] satisfies { name: string; category: string; icon: LucideIcon }[]

const categories = ['All methods', ...new Set(methods.map(method => method.category))]

export function FundingPage({ mode }: { mode: 'deposit' | 'withdraw' }) {
  const [category, setCategory] = useState(categories[0])
  const [account, setAccount] = useState<Account>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const deposit = mode === 'deposit'
  const title = deposit ? 'Deposit' : 'Withdrawal'
  const DirectionIcon = deposit ? ArrowDownLeft : ArrowUpRight

  useEffect(() => {
    const controller = new AbortController()
    api<Account>('/me', {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    }).then(user => { if (user.role === 'admin') location.replace('/admin'); else setAccount(user) }).catch(failure => {
      if (!controller.signal.aborted && (!(failure instanceof APIError) || failure.status !== 401)) {
        setError(errorText(failure))
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [])

  return <>
    <header className="site-head">
      <Brand />
      <a href="/trade" className="secondary-button">Trading terminal <ArrowUpRight size={15} /></a>
    </header>

    <main className="funding">
      <nav className="funding-nav" aria-label="Wallet navigation">
        <a href="/wallet/deposit" aria-current={deposit ? 'page' : undefined}><ArrowDownLeft size={16} /> Deposit</a>
        <a href="/wallet/withdraw" aria-current={!deposit ? 'page' : undefined}><ArrowUpRight size={16} /> Withdrawal</a>
        <a href="/trade?section=wallet"><Clock3 size={16} /> Wallet activity</a>
      </nav>

      <header className="funding-heading">
        <span className="funding-icon"><DirectionIcon size={24} /></span>
        <h1>{title}</h1>
      </header>

      <div className="funding-grid">
        <aside className="funding-panel funding-summary" aria-labelledby="funding-balance">
          <h2 id="funding-balance"><Wallet size={18} /> Account balances</h2>
          <dl>
            {!deposit && <div><dt>{account?.email.endsWith('@guest.invalid') ? 'Demo balance' : 'Wallet balance'}</dt><dd>{loading ? 'Loading…' : account ? units(account.balance) : '—'}</dd>
              {account && <small>Virtual units</small>}</div>}
            <div><dt>Cash balance</dt><dd>—</dd><small>Cash wallet unavailable</small></div>
            {!deposit && <div><dt>Available for withdrawal</dt><dd>—</dd></div>}
          </dl>
          {error && <p className="negative" role="alert">{error}</p>}
          {!deposit && !loading && !account && !error && <a href={'/login?next=' + mode} className="secondary-button">Sign in to see demo balance</a>}
        </aside>

        <section className="funding-panel" aria-labelledby="funding-options">
          <h2 id="funding-options">{deposit ? 'Payment methods' : 'Withdrawal options'}</h2>
          <div className="funding-notice">
            <LockKeyhole size={18} />
            <div><strong>{deposit ? 'Deposits are unavailable' : 'Withdrawals are unavailable'}</strong>
              <p>{deposit ? 'Payment methods will become available when a gateway is connected.' : 'Withdrawals require a connected payout provider and an available cash balance.'}</p>
            </div>
          </div>

          {deposit ? <>
            <div className="funding-filters" role="group" aria-label="Payment categories">
              {categories.map(value => <button key={value} type="button" className="secondary-button"
                aria-pressed={value === category} onClick={() => setCategory(value)}>{value}</button>)}
            </div>
            <ul className="funding-methods" aria-label="Payment methods">
              {methods.filter(method => category === categories[0] || method.category === category).map(({ name, category, icon: Icon }) =>
                <li key={name}><span className="funding-icon"><Icon size={19} /></span>
                  <span><strong>{name}</strong><small>{category}</small></span>
                  <span className="funding-method-status">Unavailable</span>
                </li>)}
            </ul>
          </> : <a className="secondary-button" href="/wallet/deposit">View deposit methods <ArrowRight size={15} /></a>}
        </section>
      </div>

      {!deposit && <section className="funding-panel funding-requests" aria-labelledby="funding-requests-title">
        <h2 id="funding-requests-title">Withdrawal requests</h2>
        <div className="funding-empty"><Clock3 size={20} /><p>No withdrawal requests.</p></div>
      </section>}

      <section className="funding-panel funding-faq" aria-labelledby="funding-help">
        <h2 id="funding-help">{title} help</h2>
        <details><summary>{deposit ? 'When can I make a deposit?' : 'When can I make a withdrawal?'}</summary>
          <p>{deposit ? 'Once a payment gateway is connected, this page will show the available payment methods.' : 'This page will show withdrawal options once a payout provider is connected.'}</p>
        </details>
        {!deposit && <details><summary>Can I withdraw my demo balance?</summary>
          <p>Demo balances use virtual units for practice. Cash payments and withdrawals use a separate cash wallet.</p>
        </details>}
      </section>
    </main>
  </>
}
