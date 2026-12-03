import { useCallback, useEffect, useState } from 'react'
import { Pause, Play, Search } from 'lucide-react'
import { api, errorText, type AuditEntry, type Instrument } from './api'
import { Alert, Badge, Card, Empty, Kpi, Modal, PageHeader, whenText } from './adminUi'

const categories: Record<string, string> = { currencies: 'Currencies', crypto: 'Crypto', commodities: 'Commodities', stocks: 'Stocks' }

function PolicyRow({ market, busy, onSave }: { market: Instrument; busy: boolean; onSave: (market: Instrument, enabled: boolean, payoutBps: number) => void }) {
  const [enabled, setEnabled] = useState(market.enabled)
  const [payout, setPayout] = useState(String(market.payoutBps / 100))
  const payoutBps = Math.round(Number(payout) * 100)
  const valid = payoutBps >= 100 && payoutBps <= 9900
  const dirty = enabled !== market.enabled || payoutBps !== market.payoutBps
  const change = market.change24h
  return <tr>
    <td><strong>{market.name}</strong><span className="adm-sub">{market.id}</span></td>
    <td><Badge>{categories[market.category ?? 'currencies'] ?? market.category}</Badge></td>
    <td className={'num ' + (change == null ? '' : change >= 0 ? 'adm-tone-positive' : 'adm-tone-negative')}>
      {change == null ? '—' : (change >= 0 ? '+' : '') + change.toFixed(2) + '%'}</td>
    <td><label className="adm-switch"><input type="checkbox" role="switch" checked={enabled} aria-label={'Trading enabled for ' + market.name}
      onChange={event => setEnabled(event.target.checked)}/><span aria-hidden="true"/><em>{enabled ? 'Enabled' : 'Paused'}</em></label></td>
    <td className="num"><label className="adm-suffix"><span className="sr-only">Payout % for {market.name}</span>
      <input type="number" min="1" max="99" step="0.01" value={payout} required aria-invalid={!valid} onChange={event => setPayout(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && dirty && valid && !busy) onSave(market, enabled, payoutBps) }}/><b>%</b></label></td>
    <td className="num"><button type="button" className={dirty ? 'primary-button' : 'secondary-button'} disabled={busy || !dirty || !valid}
      onClick={() => onSave(market, enabled, payoutBps)}>Save</button></td>
  </tr>
}

export function AdminMarkets({ markets, onChange }: { markets: Instrument[]; onChange: (market: Instrument) => void }) {
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('')
  const [bulk, setBulk] = useState<boolean>()

  const query = search.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const visible = markets.filter(market =>
    market.id.replace(/-/g, '').includes(query) &&
    (!status || market.enabled === (status === 'enabled')) &&
    (!category || (market.category ?? 'currencies') === category))
  const enabledCount = markets.filter(market => market.enabled).length
  const averagePayout = markets.length ? markets.reduce((sum, market) => sum + market.payoutBps, 0) / markets.length / 100 : 0
  const names = new Map(markets.map(market => [market.id, market.name]))

  const loadAudit = useCallback(async (signal?: AbortSignal) => {
    try {
      setAudit(await api<AuditEntry[]>('/admin/audit', { signal }))
    } catch (failure) {
      if (!signal?.aborted) setError(errorText(failure))
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    void loadAudit(controller.signal)
    return () => controller.abort()
  }, [loadAudit])

  async function save(market: Instrument, enabled: boolean, payoutBps: number) {
    const updated = await api<Instrument>('/admin/instruments/' + market.id, { method: 'PUT', body: JSON.stringify({ enabled, payoutBps }) })
    onChange(updated)
    return updated
  }

  async function saveOne(market: Instrument, enabled: boolean, payoutBps: number) {
    setSaving(true)
    setNotice('')
    setError('')
    try {
      const updated = await save(market, enabled, payoutBps)
      setNotice(updated.name + ' policy saved.')
      await loadAudit()
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setSaving(false)
    }
  }

  async function applyBulk(enabled: boolean) {
    setSaving(true)
    setNotice('')
    setError('')
    const targets = visible.filter(market => market.enabled !== enabled)
    let done = 0
    try {
      for (const market of targets) {
        await save(market, enabled, market.payoutBps)
        done++
      }
      setNotice((enabled ? 'Enabled ' : 'Paused ') + done + ' markets.')
    } catch (failure) {
      setError(errorText(failure) + (done ? ' ' + done + ' markets were updated before the error.' : ''))
    } finally {
      setBulk(undefined)
      setSaving(false)
      await loadAudit()
    }
  }

  return <>
    <PageHeader title="Market policies" subtitle="Availability and payout per market. Changes apply to future trades only."/>
    <div className="adm-kpis adm-kpis-3">
      <Kpi label="Markets" value={markets.length} sub={enabledCount + ' enabled'}/>
      <Kpi label="Paused" value={markets.length - enabledCount} valueTone={markets.length > enabledCount ? 'warning' : 'neutral'} sub="Hidden from new trades"/>
      <Kpi label="Average payout" value={averagePayout.toFixed(1) + '%'} sub="Across all markets"/>
    </div>
    {notice && <Alert kind="success">{notice}</Alert>}
    {error && <Alert kind="error">{error}</Alert>}

    <div className="adm-toolbar">
      <label className="grow">Find pair<span className="adm-input-icon"><Search size={15}/><input type="search" value={search} placeholder="EUR / USD" onChange={event => setSearch(event.target.value)}/></span></label>
      <label>Category<select value={category} onChange={event => setCategory(event.target.value)}>
        <option value="">All categories</option>{Object.entries(categories).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Status<select value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">All policies</option><option value="enabled">Enabled</option><option value="paused">Paused</option></select></label>
      <button type="button" className="secondary-button" onClick={() => { setSearch(''); setStatus(''); setCategory('') }}>Clear filters</button>
      <button type="button" className="secondary-button" disabled={saving || !visible.some(market => !market.enabled)} onClick={() => setBulk(true)}><Play size={14}/> Enable shown</button>
      <button type="button" className="secondary-button" disabled={saving || !visible.some(market => market.enabled)} onClick={() => setBulk(false)}><Pause size={14}/> Pause shown</button>
    </div>

    <Card className="adm-flush">
      {markets.length === 0 && !error && <p role="status" className="adm-muted adm-pad">Loading markets…</p>}
      {markets.length > 0 && !visible.length && <Empty>No matching markets.</Empty>}
      {!!visible.length && <div className="adm-table-wrap"><table className="adm-table">
        <thead><tr><th>Market</th><th>Category</th><th className="num">24h change</th><th>Trading</th><th className="num">Payout</th><th className="num"><span className="sr-only">Save</span></th></tr></thead>
        <tbody>{visible.map(market => <PolicyRow key={market.id + market.enabled + market.payoutBps} market={market} busy={saving} onSave={saveOne}/>)}</tbody>
      </table></div>}
    </Card>

    <Card title="Policy change history" hint="Latest 50 changes">
      {audit.length === 0 ? <p className="adm-muted">No changes recorded.</p> : <div className="adm-table-wrap"><table className="adm-table">
        <thead><tr><th>Time</th><th>Market</th><th>Trading</th><th className="num">Payout</th></tr></thead>
        <tbody>{audit.map(item => <tr key={item.id}>
          <td>{whenText(item.at)}</td><td>{names.get(item.instrument) ?? item.instrument}</td>
          <td>{item.oldEnabled === item.newEnabled ? <span className="adm-muted">Unchanged</span> : <>{item.oldEnabled ? 'Enabled' : 'Paused'} → <strong>{item.newEnabled ? 'Enabled' : 'Paused'}</strong></>}</td>
          <td className="num">{item.oldPayoutBps === item.newPayoutBps ? <span className="adm-muted">Unchanged</span> : <>{item.oldPayoutBps / 100}% → <strong>{item.newPayoutBps / 100}%</strong></>}</td>
        </tr>)}</tbody>
      </table></div>}
    </Card>

    {bulk !== undefined && <Modal title={(bulk ? 'Enable' : 'Pause') + ' shown markets'} onClose={() => !saving && setBulk(undefined)}>
      <div className="adm-form">
        <p className="adm-modal-summary">{visible.filter(market => market.enabled !== bulk).length} markets will be {bulk ? 'enabled' : 'paused'}. Payouts stay unchanged and open trades are not affected.</p>
        <div className="adm-form-actions">
          <button type="button" className="secondary-button" disabled={saving} onClick={() => setBulk(undefined)}>Cancel</button>
          <button type="button" className="primary-button" disabled={saving} onClick={() => void applyBulk(bulk)}>{saving ? 'Applying…' : 'Apply'}</button>
        </div>
      </div>
    </Modal>}
  </>
}
