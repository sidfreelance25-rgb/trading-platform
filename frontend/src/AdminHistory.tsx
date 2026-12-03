import { useEffect, useState } from 'react'
import { Download, X } from 'lucide-react'
import { api, errorText, price, units } from './api'
import { Alert, Badge, Card, Empty, PageHeader, downloadCsv, whenText, type Tone } from './adminUi'
import type { Customer } from './AdminUsers'

export type HistoryView = 'transactions' | 'trades' | 'actions'
type RecordPage = { items: HistoryRecord[]; nextBefore: number }
type HistoryRecord = {
  id: number; accountId: number; email: string; deleted: boolean; kind: string; amount: number; balance: number; at: string
  market?: string; direction?: string; tradeId?: number; actor?: string; reason?: string
  duration?: number; entry?: number; exit?: number
}

const kinds = {
  transactions: ['OPENING', 'STAKE', 'WIN', 'LOSS', 'SOLD', 'REFUND', 'RESET', 'ADMIN_CREDIT'],
  trades: ['OPEN', 'WIN', 'LOSS', 'SOLD', 'REFUND'],
  actions: ['CREATE', 'CREDIT', 'DELETE'],
}
const titles: Record<HistoryView, [string, string]> = {
  transactions: ['Wallet transactions', 'Every ledger movement across customer wallets, newest first.'],
  trades: ['Trade transactions', 'Every trade placed by customers, with entry and exit prices.'],
  actions: ['Admin activity', 'Account creations, credits and deletions made by staff.'],
}
const kindTone = (kind: string): Tone => ({
  WIN: 'positive', ADMIN_CREDIT: 'positive', CREDIT: 'positive', CREATE: 'info', LOSS: 'negative', DELETE: 'negative',
  OPEN: 'info', STAKE: 'neutral', REFUND: 'warning', RESET: 'warning',
} as Record<string, Tone>)[kind] ?? 'neutral'
const emptyFilters = { q: '', kind: '', market: '', status: '' }

export function AdminHistory({ view, customer, clearCustomer }: { view: HistoryView; customer?: Customer; clearCustomer: () => void }) {
  const [page, setPage] = useState<RecordPage>()
  const [filters, setFilters] = useState(emptyFilters)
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

  const [title, subtitle] = titles[view]
  const typeLabel = view === 'trades' ? 'Outcome' : 'Type'
  const exportRows = () => page && downloadCsv(view + '.csv', [
    ['ID', 'Account ID', 'Email', typeLabel, 'Virtual amount',
      ...(view === 'trades' ? ['Market', 'Direction', 'Duration', 'Entry', 'Exit', 'Credit'] : view === 'transactions' ? ['Balance after', 'Trade ID'] : ['Actor', 'Reason']), 'Time'],
    ...page.items.map(item => [item.id, item.accountId, item.email, item.kind, units(item.amount),
      ...(view === 'trades' ? [item.market ?? '', item.direction === 'UP' ? 'Up' : 'Down', item.duration + 's',
        item.entry == null ? '' : price(item.entry, item.market ?? ''), item.exit == null ? '' : price(item.exit, item.market ?? ''), units(item.balance)]
        : view === 'transactions' ? [units(item.balance), item.tradeId ?? ''] : [item.actor ?? '', item.reason ?? '']), new Date(item.at).toISOString()]),
  ])

  return <>
    <PageHeader title={title} subtitle={subtitle} actions={!!page?.items.length && <button type="button" className="secondary-button" onClick={exportRows}>
      <Download size={15}/> Export CSV</button>}/>
    {customer && <div className="adm-chip"><span>Showing <strong>{customer.email}</strong> · Account #{customer.id}</span>
      <button type="button" className="icon-button" aria-label="Show all customers" onClick={() => { clearCustomer(); setCursor(0) }}><X size={15}/></button></div>}
    <form className="adm-toolbar" onReset={() => { clearCustomer(); setCursor(0); setFilters(emptyFilters) }} onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      setCursor(0)
      setFilters({ q: String(data.get('q') ?? ''), kind: String(data.get('kind') ?? ''), market: String(data.get('market') ?? ''), status: String(data.get('status') ?? '') })
    }}>
      {!customer && <label className="grow">Email <input name="q" maxLength={254} placeholder="Search by customer email"/></label>}
      <label>{typeLabel} <select name="kind" aria-label={typeLabel}>
        <option value="">All</option>{kinds[view].map(kind => <option key={kind}>{kind}</option>)}
      </select></label>
      {view === 'trades' && <label>Market ID <input name="market" maxLength={32} placeholder="EURUSD-OTC"/></label>}
      {!customer && <label>Account status <select name="status" aria-label="Account status">
        <option value="">All accounts</option><option value="deleted">Deleted accounts</option>
      </select></label>}
      <button className="primary-button">Apply filters</button>
      <button className="secondary-button" type="reset">Clear filters</button>
    </form>

    <Card className="adm-flush">
      {error && <div className="adm-pad"><Alert kind="error">{error}</Alert></div>}
      {!error && !page && <p role="status" className="adm-muted adm-pad">Loading records…</p>}
      {page?.items.length === 0 && <Empty>No matching records.</Empty>}
      {!!page?.items.length && <div className="adm-table-wrap"><table className="adm-table">
        <thead><tr><th>ID</th><th>Account ID</th><th>Email</th><th>{typeLabel}</th><th className="num">Virtual amount</th>
          {view === 'trades' && <><th>Market</th><th>Direction</th><th className="num">Duration</th><th className="num">Entry</th><th className="num">Exit</th><th className="num">Credit</th></>}
          {view === 'transactions' && <><th className="num">Balance after</th><th>Trade ID</th></>}
          {view === 'actions' && <><th>Actor</th><th>Reason</th></>}<th>Time</th></tr></thead>
        <tbody>{page.items.map(item => <tr key={item.id}>
          <td className="adm-muted">{item.id}</td><td>{item.accountId}</td>
          <td>{item.email}{item.deleted && <span className="adm-badge adm-badge-neutral adm-inline">Deleted</span>}</td>
          <td><Badge tone={kindTone(item.kind)}>{item.kind}</Badge></td><td className="num">{units(item.amount)}</td>
          {view === 'trades' && <><td>{item.market}</td><td>{item.direction === 'UP' ? 'Up' : 'Down'}</td><td className="num">{item.duration}s</td>
            <td className="num">{item.entry == null ? '—' : price(item.entry, item.market ?? '')}</td>
            <td className="num">{item.exit == null ? '—' : price(item.exit, item.market ?? '')}</td><td className="num">{units(item.balance)}</td></>}
          {view === 'transactions' && <><td className="num">{units(item.balance)}</td><td>{item.tradeId ?? '—'}</td></>}
          {view === 'actions' && <><td>{item.actor}</td><td>{item.reason}</td></>}<td>{whenText(item.at)}</td>
        </tr>)}</tbody>
      </table></div>}
      {(cursor > 0 || !!page?.nextBefore) && <div className="adm-paging">
        {cursor > 0 && <button className="secondary-button" onClick={() => setCursor(0)}>Newest records</button>}
        {!!page?.nextBefore && <button className="secondary-button" onClick={() => setCursor(page.nextBefore)}>Older records</button>}
      </div>}
    </Card>
  </>
}
