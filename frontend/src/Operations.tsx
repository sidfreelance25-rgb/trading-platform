import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, errorText, units } from './api'

type Customer = { id: number; email: string; role: string; balance: number; suspended: boolean; reconciled: boolean }
type CustomerPage = { customers: Customer[]; nextAfter: number }
type Restriction = { id: number; actor: string; customer: string; suspended: boolean; reason: string; at: string }
type Overview = { customers: number; suspended: number; openTrades: number; overdueTrades: number; activeSockets: number }

export function AdminOperations() {
  const [overview, setOverview] = useState<Overview>()
  const [customers, setCustomers] = useState<CustomerPage>()
  const [audit, setAudit] = useState<Restriction[]>([])
  const [after, setAfter] = useState(0)
  const [selected, setSelected] = useState<Customer>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const load = useCallback(async (signal?: AbortSignal) => {
    const [stats, page, records] = await Promise.all([
      api<Overview>('/admin/overview', { signal }),
      api<CustomerPage>('/admin/customers' + (after ? '?after=' + after : ''), { signal }),
      api<Restriction[]>('/admin/customer-audit', { signal }),
    ])
    if (signal?.aborted) return
    setOverview(stats)
    setCustomers(page)
    setAudit(records)
  }, [after])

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
    const reason = new FormData(event.currentTarget).get('reason')
    setError('')
    setNotice('')
    setSaving(true)
    try {
      await api<void>('/admin/customers/' + selected.id + '/restrictions', {
        method: 'POST', body: JSON.stringify({ suspended: !selected.suspended, reason }),
      })
      setNotice(selected.suspended ? 'Customer access restored.' : 'Customer access suspended and sessions revoked.')
      setSelected(undefined)
      await load()
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setSaving(false)
    }
  }

  return <section className="admin-panel">
    <h2>Operations overview</h2>
    {overview && <dl className="operations-stats">
      <div><dt>Customers</dt><dd>{overview.customers}</dd></div>
      <div><dt>Suspended</dt><dd>{overview.suspended}</dd></div>
      <div><dt>Open predictions</dt><dd>{overview.openTrades}</dd></div>
      <div><dt>Overdue predictions</dt><dd>{overview.overdueTrades}</dd></div>
      <div><dt>Active WebSockets</dt><dd>{overview.activeSockets}</dd></div>
    </dl>}
    {error && <p role="alert" className="negative">{error}</p>}
    {notice && <p role="status" className="positive">{notice}</p>}
    <h3>Customers and wallet reconciliation</h3>
    {customers && <div className="table-scroll"><table>
      <thead><tr><th>Email</th><th>Role</th><th>Virtual balance</th><th>Ledger</th><th>Access</th><th>Actions</th></tr></thead>
      <tbody>{customers.customers.map(item => <tr key={item.id}>
        <td>{item.email}</td><td>{item.role}</td><td>{units(item.balance)}</td>
        <td>{item.reconciled ? 'Matched' : 'Mismatch'}</td><td>{item.suspended ? 'Suspended' : 'Active'}</td>
        <td>{item.role === 'user' && <button type="button" className="secondary-button" disabled={saving} onClick={() => setSelected(item)}>
          {item.suspended ? 'Restore' : 'Suspend'}
        </button>}</td>
      </tr>)}</tbody>
    </table></div>}
    {selected && <form key={selected.id} onSubmit={event => void change(event)}>
      <strong>{selected.suspended ? 'Restore' : 'Suspend'} {selected.email}</strong>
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
    <h3>Customer access audit</h3>
    {audit.length === 0 ? <p>No customer access changes recorded.</p> : <ul>{audit.map(item =>
      <li key={item.id}>{item.customer} {item.suspended ? 'suspended' : 'restored'} by {item.actor} · {item.reason} · {new Date(item.at).toLocaleString()}</li>
    )}</ul>}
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
