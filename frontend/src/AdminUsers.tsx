import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, Download, KeyRound } from 'lucide-react'
import { api, errorText, requestId, units } from './api'
import { Alert, Badge, Card, Empty, Modal, PageHeader, dayText, downloadCsv, whenText } from './adminUi'

export type Customer = {
  id: number; email: string; name: string; role: string; balance: number; suspended: boolean; deleted: boolean
  reconciled: boolean; joined: string | null; trades: number
}
type CustomerPage = { customers: Customer[]; nextAfter: number }
type Restriction = { id: number; actor: string; customer: string; suspended: boolean; reason: string; at: string }
type Mode = 'users' | 'create' | 'restrictions'
type Action = 'access' | 'credit' | 'delete'

const titles: Record<Mode, [string, string]> = {
  users: ['User management', 'Search customers, review wallets and manage access.'],
  create: ['Add user', 'Create a customer account with a starting password.'],
  restrictions: ['Customer access audit', 'Every suspension and restoration, newest first.'],
}

export function AdminUsers({ mode, onHistory }: { mode: Mode; onHistory: (customer: Customer, view: 'transactions' | 'trades') => void }) {
  const [customers, setCustomers] = useState<CustomerPage>()
  const [audit, setAudit] = useState<Restriction[]>()
  const [after, setAfter] = useState(0)
  const [filter, setFilter] = useState({ q: '', status: '', kind: '' })
  const [selected, setSelected] = useState<{ customer: Customer; action: Action }>()
  const pendingCredit = useRef<{ payload: string; key: string }>(undefined)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const load = useCallback(async (signal?: AbortSignal) => {
    if (mode === 'users') {
      const query = new URLSearchParams({ ...filter, after: after ? String(after) : '' })
      setCustomers(await api<CustomerPage>('/admin/customers?' + query, { signal }))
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
      setShowPassword(false)
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setSaving(false)
    }
  }

  function generatePassword(form: HTMLFormElement | null) {
    const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    const bytes = crypto.getRandomValues(new Uint8Array(14))
    const input = form?.elements.namedItem('password')
    if (input instanceof HTMLInputElement) input.value = Array.from(bytes, byte => alphabet[byte % alphabet.length]).join('')
    setShowPassword(true)
  }

  const [title, subtitle] = titles[mode]
  const verb = selected && (selected.action === 'credit' ? 'Credit' : selected.action === 'delete' ? 'Delete' : selected.customer.suspended ? 'Restore' : 'Suspend')

  return <>
    <PageHeader title={title} subtitle={subtitle} actions={mode === 'users' && customers?.customers.length ? <button type="button" className="secondary-button" onClick={() =>
      downloadCsv('customers.csv', [['ID', 'Email', 'Name', 'Joined', 'Trades', 'Balance', 'Ledger', 'Status'], ...customers.customers.map(item => [
        item.id, item.email, item.name, item.joined ?? '', item.trades, units(item.balance), item.reconciled ? 'Matched' : 'Mismatch',
        item.deleted ? 'Deleted' : item.suspended ? 'Suspended' : 'Active'])])}><Download size={15}/> Export CSV</button> : undefined}/>
    {error && !selected && <Alert kind="error">{error}</Alert>}
    {notice && <Alert kind="success">{notice}</Alert>}

    {mode === 'users' && <>
      <form className="adm-toolbar" key={filter.q + filter.status + filter.kind} onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        setAfter(0)
        setSelected(undefined)
        setFilter({ q: String(data.get('q') ?? ''), status: String(data.get('status') ?? ''), kind: String(data.get('kind') ?? '') })
      }}>
        <label className="grow">Search users <input name="q" defaultValue={filter.q} maxLength={254} placeholder="Email or user ID"/></label>
        <label>Account type <select name="kind" defaultValue={filter.kind}><option value="">All customers</option><option value="registered">Registered</option><option value="guest">Guest demo</option></select></label>
        <label>Status <select name="status" aria-label="Status" defaultValue={filter.status}>
          <option value="">All accounts</option><option value="active">Active</option>
          <option value="suspended">Suspended</option><option value="deleted">Deleted</option>
        </select></label>
        <button className="primary-button" disabled={saving}>Apply filters</button>
        <button className="secondary-button" type="button" onClick={event => {
          setAfter(0); setSelected(undefined); setFilter({ q: '', status: '', kind: '' }); event.currentTarget.form?.reset()
        }}>Clear filters</button>
      </form>

      <Card className="adm-flush">
        {!customers && !error && <p role="status" className="adm-muted adm-pad">Loading users…</p>}
        {customers?.customers.length === 0 && <Empty>No matching users.</Empty>}
        {!!customers?.customers.length && <div className="adm-table-wrap"><table className="adm-table">
          <thead><tr><th>ID</th><th>Customer</th><th>Joined</th><th className="num">Trades</th><th className="num">Wallet balance</th><th>Ledger</th><th>Access</th><th>Actions</th></tr></thead>
          <tbody>{customers.customers.map(item => <tr key={item.id}>
            <td className="adm-muted">{item.id}</td>
            <td><div className="adm-person"><span className="adm-avatar" aria-hidden="true">{(item.name || item.email).slice(0, 1).toUpperCase()}</span>
              <span><strong>{item.name || item.email}</strong>{item.name && <span className="adm-sub">{item.email}</span>}</span>
              {item.email.endsWith('@guest.invalid') && <Badge tone="info">Guest</Badge>}</div></td>
            <td>{dayText(item.joined)}</td>
            <td className="num">{item.trades.toLocaleString()}</td>
            <td className="num">{units(item.balance)}</td>
            <td>{item.reconciled ? <Badge tone="positive">Matched</Badge> : <Badge tone="negative">Mismatch</Badge>}</td>
            <td>{item.deleted ? <Badge tone="neutral">Deleted</Badge> : item.suspended ? <Badge tone="warning">Suspended</Badge> : <Badge tone="positive">Active</Badge>}</td>
            <td><details className="adm-manage"><summary>Manage <ChevronDown size={14}/></summary><div className="adm-row-actions">
              <button type="button" className="secondary-button" onClick={() => onHistory(item, 'transactions')}>Wallet</button>
              <button type="button" className="secondary-button" onClick={() => onHistory(item, 'trades')}>Trades</button>
              {item.role === 'user' && !item.deleted && (['credit', 'access', 'delete'] as const).map(action =>
                <button key={action} type="button" className={'secondary-button' + (action === 'delete' ? ' danger' : '')} disabled={saving}
                  onClick={() => { setNotice(''); setError(''); setSelected({ customer: item, action }) }}>
                  {action === 'credit' ? 'Add balance' : action === 'delete' ? 'Delete' : item.suspended ? 'Restore' : 'Suspend'}
                </button>)}
            </div></details></td>
          </tr>)}</tbody>
        </table></div>}
        {(after > 0 || Boolean(customers?.nextAfter)) && <div className="adm-paging">
          {after > 0 && <button className="secondary-button" disabled={saving} onClick={() => { setSelected(undefined); setAfter(0) }}>First page</button>}
          {Boolean(customers?.nextAfter) && <button className="secondary-button" disabled={saving} onClick={() => {
            setSelected(undefined)
            setAfter(customers!.nextAfter)
          }}>Next page</button>}
        </div>}
      </Card>
    </>}

    {mode === 'create' && <Card title="New customer" hint="The customer starts with a fresh virtual wallet and can change nothing until they sign in.">
      <form className="adm-form" onSubmit={event => void create(event)}>
        <label>Email <input type="email" name="email" required maxLength={254} autoComplete="off" placeholder="customer@example.com"/></label>
        <label>Initial password <input type={showPassword ? 'text' : 'password'} name="password" autoComplete="new-password" required minLength={6} maxLength={128}/></label>
        <div className="adm-form-actions">
          <button type="button" className="secondary-button" onClick={event => generatePassword(event.currentTarget.form)}><KeyRound size={15}/> Generate password</button>
          <button className="primary-button" disabled={saving}>Create user</button>
        </div>
      </form>
    </Card>}

    {mode === 'restrictions' && <Card className="adm-flush">
      {!audit && !error && <p role="status" className="adm-muted adm-pad">Loading audit…</p>}
      {audit?.length === 0 && <Empty>No customer access changes recorded.</Empty>}
      {!!audit?.length && <ul className="adm-timeline">{audit.map(item => <li key={item.id}>
        <i className={item.suspended ? 'warn' : 'ok'} aria-hidden="true"/>
        <div><p>{item.customer} {item.suspended ? 'suspended' : 'restored'} by {item.actor}</p>
          <small>{item.reason} · {whenText(item.at)}</small></div>
      </li>)}</ul>}
    </Card>}

    {selected && <Modal title={verb + ' ' + selected.customer.email} onClose={() => !saving && setSelected(undefined)}>
      <form key={selected.customer.id + selected.action} className="adm-form" onSubmit={event => void change(event)}>
        {error && <Alert kind="error">{error}</Alert>}
        <p className="adm-modal-summary">Wallet balance <strong>{units(selected.customer.balance)}</strong> virtual units</p>
        {selected.action === 'delete' && <Alert kind="info">Deletes access and keeps wallet and trade records.</Alert>}
        {selected.action === 'access' && !selected.customer.suspended && <Alert kind="info">Suspending signs the customer out on every device.</Alert>}
        {selected.action === 'credit' && <label>Virtual units <input name="amount" type="number" min="0.01" max="1000000" step="0.01" required autoFocus/></label>}
        <label>Reason <input name="reason" required minLength={3} maxLength={300} placeholder="Visible in the admin activity log"/></label>
        <div className="adm-form-actions">
          <button type="button" className="secondary-button" disabled={saving} onClick={() => setSelected(undefined)}>Cancel</button>
          <button className={selected.action === 'delete' ? 'primary-button danger' : 'primary-button'} disabled={saving}>Confirm</button>
        </div>
      </form>
    </Modal>}
  </>
}
