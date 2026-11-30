import { useEffect, useState, type FormEvent } from 'react'
import { api, errorText, type AuditEntry, type Instrument } from './api'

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
