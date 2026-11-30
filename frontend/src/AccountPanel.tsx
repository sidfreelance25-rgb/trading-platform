import { useEffect, useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { api, errorText, units, type Account, type AuditEntry, type Instrument } from './api'

export function AuthDialog({ mode, onMode, onDone }: {
  mode: 'login' | 'register' | null
  onMode: (value: 'login' | 'register' | null) => void
  onDone: (value: Account) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const dialog = ref.current
    if (mode && !dialog?.open) dialog?.showModal()
    if (!mode && dialog?.open) dialog.close()
  }, [mode])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const account = await api<Account>('/auth/' + mode, {
        method: 'POST', body: JSON.stringify({ email: data.get('email'), password: data.get('password') }),
      })
      onDone(account)
      onMode(null)
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog ref={ref} onClose={() => onMode(null)} onCancel={event => { if (busy) event.preventDefault() }} className="auth-dialog">
      {mode && <form onSubmit={submit}>
        <div className="dialog-header">
          <h2>{mode === 'register' ? 'Create demo account' : 'Sign in'}</h2>
          <button className="icon-button" type="button" disabled={busy} aria-label="Close sign-in dialog" onClick={() => {
            setError('')
            onMode(null)
          }}><X size={19} /></button>
        </div>
        {mode === 'register' && <p>Start with {units(1_000_000)} virtual units.</p>}
        <label>Email <input autoComplete="email" name="email" type="email" required maxLength={254} placeholder="you@example.com" /></label>
        <label>Password <input autoComplete={mode === 'register' ? 'new-password' : 'current-password'} name="password" type="password"
          required minLength={mode === 'register' ? 12 : undefined} maxLength={128} /></label>
        {mode === 'register' && <small>Use at least 12 characters.</small>}
        {error && <p role="alert" className="negative">{error}</p>}
        <button className="primary-button" disabled={busy}>{busy ? 'Working…' : mode === 'register' ? 'Create account' : 'Sign in'}</button>
        <button type="button" className="text-button" disabled={busy} onClick={() => {
          setError('')
          onMode(mode === 'register' ? 'login' : 'register')
        }}>{mode === 'register' ? 'Already registered? Sign in' : 'New here? Create a demo account'}</button>
      </form>}
    </dialog>
  )
}

export function AdminPanel({ markets, onChange }: { markets: Instrument[]; onChange: (market: Instrument) => void }) {
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    api<AuditEntry[]>('/admin/audit', { signal: controller.signal }).then(setAudit).catch(error => {
      if (!controller.signal.aborted) setError(errorText(error))
    })
    return () => controller.abort()
  }, [])

  async function update(event: FormEvent<HTMLFormElement>, market: Instrument) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setSaving(true)
    setError('')
    try {
      const updated = await api<Instrument>('/admin/instruments/' + market.id, {
        method: 'PUT', body: JSON.stringify({ enabled: data.has('enabled'), payoutBps: Math.round(Number(data.get('payout')) * 100) }),
      })
      onChange(updated)
      setAudit(await api<AuditEntry[]>('/admin/audit'))
    } catch (error) {
      setError(errorText(error))
    } finally {
      setSaving(false)
    }
  }

  return <section className="panel admin-panel">
    <h2>Market policies</h2>
    <p>Policy changes apply to future predictions.</p>
    {markets.map(market => <form key={market.id} onSubmit={event => void update(event, market)}>
      <strong>{market.name}</strong>
      <label><input name="enabled" type="checkbox" defaultChecked={market.enabled} /> Enabled</label>
      <label htmlFor={market.id + '-payout'}>Payout %</label>
      <input id={market.id + '-payout'} name="payout" type="number" min="1" max="99" step="0.01" defaultValue={market.payoutBps / 100} required />
      <button className="secondary-button" disabled={saving}>Save</button>
    </form>)}
    {error && <p role="alert" className="negative">{error}</p>}
    <h3>Audit history</h3>
    {audit.length === 0 ? <p>No changes recorded.</p> : <ul>{audit.map(item =>
      <li key={item.id}>{item.instrument} · {item.oldEnabled ? 'Enabled' : 'Paused'} → {item.newEnabled ? 'Enabled' : 'Paused'} · {item.oldPayoutBps / 100}% → {item.newPayoutBps / 100}% · {new Date(item.at).toLocaleString()}</li>
    )}</ul>}
  </section>
}
