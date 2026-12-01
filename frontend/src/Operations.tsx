import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { requestId, api, errorText, units } from './api'

export type Customer = { id: number; email: string; role: string; balance: number; suspended: boolean; deleted: boolean; reconciled: boolean }
type CustomerPage = { customers: Customer[]; nextAfter: number }
type Restriction = { id: number; actor: string; customer: string; suspended: boolean; reason: string; at: string }
type Overview = { customers: number; suspended: number; openTrades: number; overdueTrades: number; activeSockets: number }

export function AdminOperations({ mode, onHistory }: { mode: 'users' | 'overview' | 'create' | 'restrictions'; onHistory: (customer: Customer, view: 'transactions' | 'trades') => void }) {
  const [overview, setOverview] = useState<Overview>()
  const [customers, setCustomers] = useState<CustomerPage>()
  const [audit, setAudit] = useState<Restriction[]>([])
  const [after, setAfter] = useState(0)
  const [filter, setFilter] = useState({ q: '', status: '', kind: '' })
  const [selected, setSelected] = useState<{ customer: Customer; action: 'access' | 'credit' | 'delete' }>()

  const pendingCredit = useRef<{ payload: string; key: string }>(undefined)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const load = useCallback(async (signal?: AbortSignal) => {
    if (mode === 'users') {
      const query = new URLSearchParams({ ...filter, after: after ? String(after) : '' })
      setCustomers(await api<CustomerPage>('/admin/customers?' + query, { signal }))
    } else if (mode === 'overview') {
      setOverview(await api<Overview>('/admin/overview', { signal }))
    } else if (mode === 'restrictions') {
      setAudit(await api<Restriction[]>('/admin/customer-audit', { signal }))
    }
  }, [after, filter, mode])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal).catch(failure => {
      if (!controller.signal.aborted) setError(errorText(failure))
    })
    return () => controller.abort()
  }, [load])

  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected) return
    const data = new FormData(event.currentTarget)
    const reason = String(data.get('reason') ?? '').trim()
    const { customer, action } = selected
    const path = '/admin/customers/' + customer.id
    setError('')
    setNotice('')
    setSaving(true)
    try {
      if (action === 'credit') {
        const amount = Math.round(Number(data.get('amount')) * 100)
        const payload = JSON.stringify({ customer: customer.id, amount, reason })
        if (pendingCredit.current?.payload !== payload) pendingCredit.current = { payload, key: requestId() }
        await api(path + '/credit', {
          method: 'POST', body: JSON.stringify({ amount, reason, requestKey: pendingCredit.current.key }),
        })
        pendingCredit.current = undefined
        setNotice('Virtual wallet credited.')
      } else if (action === 'delete') {
        await api(path, { method: 'DELETE', body: JSON.stringify({ reason }) })
        setNotice('Customer deleted and sessions revoked.')
      } else {
        await api(path + '/restrictions', {
          method: 'POST', body: JSON.stringify({ suspended: !customer.suspended, reason }),
        })
        setNotice(customer.suspended ? 'Customer access restored.' : 'Customer access suspended and sessions revoked.')
      }
      setSelected(undefined)
      await load()
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setSaving(false)
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setError('')
    setNotice('')
    setSaving(true)
    try {
      const user = await api<{ email: string }>('/admin/customers', {
        method: 'POST', body: JSON.stringify({ email: data.get('email'), password: data.get('password') }),
      })

      setNotice('Created ' + user.email)
      form.reset()
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setSaving(false)
    }
  }

  return <section className="admin-panel">
    <h2>{{ overview: 'Operations overview', create: 'Add user', users: 'User management', restrictions: 'Customer access audit' }[mode]}</h2>
    {mode === 'overview' && overview && <dl className="operations-stats">
      <div><dt>Customers</dt><dd>{overview.customers}</dd></div>
      <div><dt>Suspended</dt><dd>{overview.suspended}</dd></div>
      <div><dt>Open predictions</dt><dd>{overview.openTrades}</dd></div>
      <div><dt>Overdue predictions</dt><dd>{overview.overdueTrades}</dd></div>
      <div><dt>Active WebSockets</dt><dd>{overview.activeSockets}</dd></div>
    </dl>}
    {error && <p role="alert" className="negative">{error}</p>}
    {notice && <p role="status" className="positive">{notice}</p>}
    {mode === 'users' && <form key={filter.q + filter.status + filter.kind} onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      setAfter(0)
      setSelected(undefined)
      setFilter({ q: String(data.get('q') ?? ''), status: String(data.get('status') ?? ''), kind: String(data.get('kind') ?? '') })
    }}>
      <label>Search users <input name="q" defaultValue={filter.q} maxLength={254} placeholder="Email or user ID" /></label>
      <label>Account type <select name="kind" defaultValue={filter.kind}><option value="">All customers</option><option value="registered">Registered</option><option value="guest">Guest demo</option></select></label>
      <label>Status <select name="status" aria-label="Status" defaultValue={filter.status}>
        <option value="">All accounts</option><option value="active">Active</option>
        <option value="suspended">Suspended</option><option value="deleted">Deleted</option>
      </select></label>
      <button className="secondary-button" disabled={saving}>Apply filters</button>
      <button className="secondary-button" type="button" onClick={event => { setAfter(0); setSelected(undefined); setFilter({q:'',status:'',kind:''}); event.currentTarget.form?.reset() }}>Clear filters</button>
    </form>}
    {mode === 'create' && <form onSubmit={event => void create(event)}>
      <label>Email <input type="email" name="email" required maxLength={254} /></label>
      <label>Initial password <input type="password" name="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label>
      <button className="primary-button" disabled={saving}>Create user</button>
    </form>}
    {mode === 'users' && customers?.customers.length === 0 && <p>No matching users.</p>}
    {mode === 'users' && customers && <div className="table-scroll"><table>
      <thead><tr><th>ID</th><th>Email</th><th>Wallet balance</th><th>Ledger</th><th>Access</th><th>Actions</th></tr></thead>
      <tbody>{customers.customers.map(item => <tr key={item.id}>
        <td>{item.id}</td><td>{item.email}</td><td>{units(item.balance)}</td>
        <td>{item.reconciled ? 'Matched' : 'Mismatch'}</td><td>{item.deleted ? 'Deleted' : item.suspended ? 'Suspended' : 'Active'}</td>
        <td><details><summary>Manage</summary><div className="admin-row-actions">
          <button type="button" className="secondary-button" onClick={() => onHistory(item, 'transactions')}>Wallet</button>
          <button type="button" className="secondary-button" onClick={() => onHistory(item, 'trades')}>Trades</button>
          {item.role === 'user' && !item.deleted && (['credit', 'access', 'delete'] as const).map(action =>
            <button key={action} type="button" className="secondary-button" disabled={saving} onClick={() => {

              setSelected({ customer: item, action })
            }}>
              {action === 'credit' ? 'Add balance' : action === 'delete' ? 'Delete' : item.suspended ? 'Restore' : 'Suspend'}
            </button>)}
        </div></details></td>
      </tr>)}</tbody>
    </table></div>}
    {selected && <form key={selected.customer.id + selected.action} onSubmit={event => void change(event)}>
      <strong>{selected.action === 'credit' ? 'Credit' : selected.action === 'delete' ? 'Delete' : selected.customer.suspended ? 'Restore' : 'Suspend'} {selected.customer.email}</strong>
      {selected.action === 'delete' && <p>Deletes access and keeps wallet and trade records.</p>}
      {selected.action === 'credit' && <label>Virtual units <input name="amount" type="number" min="0.01" max="1000000" step="0.01" required /></label>}
      <label>Reason <input name="reason" required minLength={3} maxLength={300} /></label>
      <button className="secondary-button" disabled={saving}>Confirm</button>
      <button type="button" className="secondary-button" disabled={saving} onClick={() => setSelected(undefined)}>Cancel</button>
    </form>}
    <div className="operations-paging">
      {after > 0 && <button className="secondary-button" disabled={saving} onClick={() => { setSelected(undefined); setAfter(0) }}>First page</button>}
      {Boolean(customers?.nextAfter) && <button className="secondary-button" disabled={saving} onClick={() => {
        setSelected(undefined)
        setAfter(customers!.nextAfter)
      }}>Next page</button>}
    </div>
    {mode === 'restrictions' && (audit.length === 0 ? <p>No customer access changes recorded.</p> : <ul>{audit.map(item =>
      <li key={item.id}>{item.customer} {item.suspended ? 'suspended' : 'restored'} by {item.actor} · {item.reason} · {new Date(item.at).toLocaleString()}</li>
    )}</ul>)}
  </section>
}

type Session = { id: string; expiresAt: string; current: boolean }

export function AccountSessions() {
  const [sessions, setSessions] = useState<Session[]>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void api<Session[]>('/auth/sessions', { signal: controller.signal }).then(setSessions).catch(failure => {
      if (!controller.signal.aborted) setError(errorText(failure))
    })
    return () => controller.abort()
  }, [])

  async function revoke(id: string) {
    setPending(true)
    setError('')
    try {
      await api<void>('/auth/sessions/' + id, { method: 'DELETE', body: '{}' })
      setSessions(items => items?.filter(item => item.id !== id))
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setPending(false)
    }
  }

  return <section className="admin-panel">
    <h2>Signed-in sessions</h2>
    {error && <p role="alert" className="negative">{error}</p>}
    {sessions ? <ul>{sessions.map(item => <li key={item.id}>
      {item.current ? 'Current session' : 'Other session'} · expires {new Date(item.expiresAt).toLocaleString()}
      {' '}{!item.current && <button type="button" className="secondary-button" disabled={pending} onClick={() => void revoke(item.id)}>Revoke session</button>}
    </li>)}</ul> : !error && <p>Loading sessions…</p>}
  </section>
}
