import { useEffect, useState, type FormEvent } from 'react'
import { api, errorText, type AuditEntry, type Instrument } from './api'

export function AdminPanel({ markets, onChange }: { markets: Instrument[]; onChange: (market: Instrument) => void }) {
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [notice, setNotice] = useState('')
  const query = search.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const visibleMarkets = markets.filter(market =>
    market.id.replace(/-/g, '').includes(query) &&
    (!status || market.enabled === (status === 'enabled'))
  )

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
    setNotice('')
    setError('')
    try {
      const updated = await api<Instrument>('/admin/instruments/' + market.id, {
        method: 'PUT', body: JSON.stringify({ enabled: data.has('enabled'), payoutBps: Math.round(Number(data.get('payout')) * 100) }),
      })
      onChange(updated)
      setNotice(updated.name + ' policy saved.')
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
    <div className="policy-filters">
      <label>Find pair<input type="search" value={search} placeholder="EUR / USD" onChange={e => setSearch(e.target.value)} /></label>
      <label>Status<select value={status} onChange={e => setStatus(e.target.value)}><option value="">All policies</option><option value="enabled">Enabled</option><option value="paused">Paused</option></select></label>
      <button className="secondary-button" onClick={() => { setSearch(''); setStatus('') }}>Clear filters</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="negative">{error}</p>}
    <details><summary>Audit history</summary>
    {audit.length === 0 ? <p>No changes recorded.</p> : <ul>{audit.map(item =>
      <li key={item.id}>{item.instrument} · {item.oldEnabled ? 'Enabled' : 'Paused'} → {item.newEnabled ? 'Enabled' : 'Paused'} · {item.oldPayoutBps / 100}% → {item.newPayoutBps / 100}% · {new Date(item.at).toLocaleString()}</li>
    )}</ul>}</details>
    {markets.length > 0 && !visibleMarkets.length && <p>No matching markets.</p>}
    {visibleMarkets.map(market => <form className="policy-row" key={market.id} onSubmit={event => void update(event, market)}>
      <strong>{market.name}</strong>
      <label><input name="enabled" type="checkbox" defaultChecked={market.enabled} /> Enabled</label>
      <label htmlFor={market.id + '-payout'}>Payout %
      <input id={market.id + '-payout'} name="payout" type="number" min="1" max="99" step="0.01" defaultValue={market.payoutBps / 100} required /></label>
      <button className="secondary-button" disabled={saving}>Save</button>
    </form>)}
  </section>
}
