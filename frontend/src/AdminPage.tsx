import { useEffect, useState } from 'react'
import { AdminPanel } from './AccountPanel'
import { AdminOperations, type Customer } from './Operations'
import { AuthPage, Brand } from './Pages'
import { api, APIError, errorText, price, units, type Account, type Instrument } from './api'

const sections = {
  overview: 'Overview',
  users: 'Users',
  create: 'Add user',
  restrictions: 'Access audit',
  transactions: 'Wallet transactions',
  trades: 'Trade transactions',
  actions: 'Admin activity',
  markets: 'Market policies',
}
type Section = keyof typeof sections
type HistoryView = 'transactions' | 'trades' | 'actions'
const kinds = {
  transactions: ['OPENING', 'STAKE', 'WIN', 'LOSS', 'REFUND', 'RESET', 'ADMIN_CREDIT'],
  trades: ['OPEN', 'WIN', 'LOSS', 'REFUND'],
  actions: ['CREATE', 'CREDIT', 'DELETE'],
}
type RecordPage = { items: HistoryRecord[]; nextBefore: number }
type HistoryRecord = {
  id: number; accountId: number; email: string; deleted: boolean; kind: string; amount: number; balance: number; at: string
  market?: string; direction?: string; tradeId?: number; actor?: string; reason?: string
  duration?: number; entry?: number; exit?: number
}

export function AdminPage() {
  const [access, setAccess] = useState<'loading' | 'signed-out' | 'denied' | 'allowed' | 'error'>('loading')
  const [error, setError] = useState('')
  const [section, setSection] = useState<Section>('overview')
  const [customer, setCustomer] = useState<Customer>()
  const [markets, setMarkets] = useState<Instrument[]>([])
  useEffect(() => {
    const controller = new AbortController()
    api<Account>('/me', { signal: controller.signal }).then(account => {
      setAccess(account.role === 'admin' ? 'allowed' : 'denied')
    }).catch(failure => {
      if (controller.signal.aborted) return
      setError(errorText(failure))
      setAccess(failure instanceof APIError && failure.status === 401 ? 'signed-out' : 'error')
    })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (access !== 'allowed' || section !== 'markets') return
    const controller = new AbortController()
    api<Instrument[]>('/instruments', { signal: controller.signal }).then(setMarkets).catch(failure => {
      if (!controller.signal.aborted) setError(errorText(failure))
    })
    return () => controller.abort()
  }, [access, section])

  if (access === 'signed-out') return <AuthPage register={false} admin />
  return <div className="staff-shell">
    <header className="site-head"><Brand/>{access === 'allowed' && <button className="secondary-button" onClick={async () => { try { await api('/auth/logout', {method:'POST', body:'{}'}); location.replace('/admin/login') } catch (failure) {setError(errorText(failure))} }}>Sign out</button>}</header>
    <main className={access === 'allowed' ? "staff-console staff-workspace" : "staff-console"}>
      <h1>Administration</h1>
      {access === 'loading' && <p role="status">Checking access…</p>}
      {access === 'denied' && <>
        <p role="alert">Administrator access required.</p>
        <div><a className="primary-button" href="/admin/login">Sign in as administrator</a></div>
      </>}
      {error && <p role="alert">{error}</p>}
      {access === 'allowed' && <>
        <div className="staff-columns"><nav aria-label="Admin sections" className="staff-nav">
          {(Object.keys(sections) as Section[]).map(key => (
            <button key={key} aria-pressed={section === key} onClick={() => { setCustomer(undefined); setError(''); setSection(key) }}>
              {sections[key]}
            </button>
          ))}
        </nav>
        <div className="staff-content" key={section}>{(section === 'users' || section === 'overview' || section === 'create' || section === 'restrictions') ? <AdminOperations key={section} mode={section} onHistory={(user, view) => { setCustomer(user); setSection(view) }} /> :
          section === 'markets' ? <AdminPanel markets={markets} onChange={value => setMarkets(items => items.map(item => item.id === value.id ? value : item))} /> :
          <AdminHistory key={section + (customer?.id ?? '')} view={section} customer={customer} clearCustomer={() => setCustomer(undefined)} />}</div></div>
      </>}
    </main>
  </div>
}

function AdminHistory({ view, customer, clearCustomer }: { view: HistoryView; customer?: Customer; clearCustomer: () => void }) {
  const [page, setPage] = useState<RecordPage>()
  const [filters, setFilters] = useState({ q: '', kind: '', market: '', status: '' })
  const [cursor, setCursor] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ ...filters, before: cursor ? String(cursor) : '', accountId: customer ? String(customer.id) : '' })
    setError('')
    setPage(undefined)
    api<RecordPage>('/admin/' + view + '?' + query, { signal: controller.signal }).then(setPage).catch(failure => {
      if (!controller.signal.aborted) setError(errorText(failure))
    })
    return () => controller.abort()
  }, [view, customer, filters, cursor])

  return <section className="admin-panel">
    <h2>{sections[view]}</h2>
    {customer && <div className="operations-paging"><strong>{customer.email} · Account #{customer.id}</strong></div>}
    <form onReset={() => { clearCustomer(); setCursor(0); setFilters({ q: '', kind: '', market: '', status: '' }) }} onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      setCursor(0)
      setFilters({ q: String(data.get('q') ?? ''), kind: String(data.get('kind') ?? ''), market: String(data.get('market') ?? ''), status: String(data.get('status') ?? '') })
    }}>
      {!customer && <label>Email <input name="q" maxLength={254} /></label>}
      <label>{view === 'trades' ? 'Outcome' : 'Type'} <select name="kind" aria-label={view === 'trades' ? 'Outcome' : 'Type'}>
        <option value="">All</option>{kinds[view].map(kind => <option key={kind}>{kind}</option>)}
      </select></label>
      {view === 'trades' && <label>Market ID <input name="market" maxLength={32} placeholder="EURUSD-OTC" /></label>}
      {!customer && <label>Account status <select name="status" aria-label="Account status">
        <option value="">All accounts</option><option value="deleted">Deleted accounts</option>
      </select></label>}
      <button className="secondary-button">Apply filters</button>
      <button className="secondary-button" type="reset">Clear filters</button>
    </form>
    {error && <p role="alert" className="negative">{error}</p>}
    {!error && !page && <p role="status">Loading records…</p>}
    {page?.items.length === 0 && <p>No matching records.</p>}
    {!!page?.items.length && <div className="table-scroll"><table>
      <thead><tr><th>ID</th><th>Account ID</th><th>Email</th><th>{view === 'trades' ? 'Outcome' : 'Type'}</th><th>Virtual amount</th>
        {view === 'trades' && <><th>Market</th><th>Direction</th><th>Duration</th><th>Entry</th><th>Exit</th><th>Credit</th></>}
        {view === 'transactions' && <><th>Balance after</th><th>Trade ID</th></>}
        {view === 'actions' && <><th>Actor</th><th>Reason</th></>}<th>Time</th></tr></thead>
      <tbody>{page.items.map(item => <tr key={item.id}>
        <td>{item.id}</td><td>{item.accountId}</td><td>{item.email}{item.deleted && <span className="deleted-account-badge">Deleted</span>}</td><td>{item.kind}</td><td>{units(item.amount)}</td>
        {view === 'trades' && <><td>{item.market}</td><td>{item.direction === 'UP' ? 'Buy' : 'Sell'}</td><td>{item.duration}s</td>
          <td>{item.entry == null ? '—' : price(item.entry, item.market ?? '')}</td>
          <td>{item.exit == null ? '—' : price(item.exit, item.market ?? '')}</td><td>{units(item.balance)}</td></>}
        {view === 'transactions' && <><td>{units(item.balance)}</td><td>{item.tradeId ?? '—'}</td></>}
        {view === 'actions' && <><td>{item.actor}</td><td>{item.reason}</td></>}<td>{new Date(item.at).toLocaleString()}</td>
      </tr>)}</tbody>
    </table></div>}
    <div className="operations-paging">
      {cursor > 0 && <button className="secondary-button" onClick={() => setCursor(0)}>Newest records</button>}
      {!!page?.nextBefore && <button className="secondary-button" onClick={() => setCursor(page.nextBefore)}>Older records</button>}
    </div>
  </section>
}
