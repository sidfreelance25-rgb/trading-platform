import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { api, errorText, units } from './api'
import { Alert, Badge, Card, Empty, Kpi, PageHeader, percent, signed, tone, whenText } from './adminUi'

type Exposure = {
  instrument: string; name: string; open: number; upCount: number; downCount: number
  upStake: number; downStake: number; upProfit: number; downProfit: number
}
type OpenTrade = { id: number; email: string; instrument: string; name: string; direction: string; stake: number; duration: number; expiresAt: string }
type Leader = { accountId: number; email: string; trades: number; volume: number; net: number }
type Risk = { markets: Exposure[]; largest: OpenTrade[]; leaders: Leader[] }

const outcomes = (row: Exposure) => {
  const ifUp = row.downStake - row.upProfit
  const ifDown = row.upStake - row.downProfit
  return { ifUp, ifDown, worst: Math.min(ifUp, ifDown) }
}

export function AdminRisk() {
  const [data, setData] = useState<Risk>()
  const [error, setError] = useState('')
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      setData(await api<Risk>('/admin/exposure', { signal }))
      setError('')
    } catch (failure) {
      if (!signal?.aborted) setError(errorText(failure))
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    const timer = setInterval(() => void load(controller.signal), 10000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [load])

  const totals = data?.markets.reduce((sum, row) => ({
    open: sum.open + row.open, stake: sum.stake + row.upStake + row.downStake, worst: sum.worst + Math.min(0, outcomes(row).worst),
  }), { open: 0, stake: 0, worst: 0 })

  return <>
    <PageHeader title="Risk exposure" subtitle="Open positions by market and the platform result if every trade on one side wins. Refreshes every 10 seconds."
      actions={<button type="button" className="secondary-button" onClick={() => void load()}><RefreshCw size={15}/> Refresh</button>}/>
    {error && <Alert kind="error">{error}</Alert>}
    {!data && !error && <p role="status" className="adm-muted">Loading exposure…</p>}
    {data && totals && <>
      <div className="adm-kpis adm-kpis-3">
        <Kpi label="Open trades" value={totals.open.toLocaleString()} sub={data.markets.length + ' markets with open positions'}/>
        <Kpi label="Open stake" value={units(totals.stake)} sub="Virtual units at risk"/>
        <Kpi label="Worst-case outcome" value={signed(totals.worst)} valueTone={totals.worst < 0 ? 'negative' : 'neutral'}
          sub="Sum of each market's worst side"/>
      </div>

      <Card title="Exposure by market" hint="Platform result if all UP trades win, or all DOWN trades win">
        {data.markets.length === 0 ? <Empty>No open trades right now.</Empty> : <div className="adm-table-wrap"><table className="adm-table">
          <thead><tr><th>Market</th><th className="num">Open</th><th>Stake split</th><th className="num">Up stake</th><th className="num">Down stake</th>
            <th className="num">If Up wins</th><th className="num">If Down wins</th></tr></thead>
          <tbody>{data.markets.map(row => {
            const { ifUp, ifDown } = outcomes(row)
            const total = row.upStake + row.downStake
            return <tr key={row.instrument}>
              <td><strong>{row.name}</strong></td>
              <td className="num">{row.open}</td>
              <td><div className="adm-split" title={percent(row.upStake, total) + '% up · ' + percent(row.downStake, total) + '% down'}>
                <i className="up" style={{ width: percent(row.upStake, total) + '%' }}/><i className="down" style={{ width: percent(row.downStake, total) + '%' }}/>
              </div></td>
              <td className="num">{units(row.upStake)} <small>({row.upCount})</small></td>
              <td className="num">{units(row.downStake)} <small>({row.downCount})</small></td>
              <td className={'num adm-tone-' + tone(ifUp)}>{signed(ifUp)}</td>
              <td className={'num adm-tone-' + tone(ifDown)}>{signed(ifDown)}</td>
            </tr>
          })}</tbody>
        </table></div>}
      </Card>

      <div className="adm-grid adm-grid-stack">
        <Card title="Largest open trades" hint="Top 10 by stake">
          {data.largest.length === 0 ? <Empty>No open trades.</Empty> : <div className="adm-table-wrap"><table className="adm-table">
            <thead><tr><th>Customer</th><th>Market</th><th>Side</th><th className="num">Stake</th><th>Expires</th></tr></thead>
            <tbody>{data.largest.map(trade => <tr key={trade.id}>
              <td>{trade.email}</td><td>{trade.name}</td>
              <td><Badge tone={trade.direction === 'UP' ? 'positive' : 'negative'}>{trade.direction === 'UP' ? 'Up' : 'Down'}</Badge></td>
              <td className="num">{units(trade.stake)}</td><td>{whenText(trade.expiresAt)}</td>
            </tr>)}</tbody>
          </table></div>}
        </Card>

        <Card title="Customers winning most" hint="Net profit over the last 7 days, profitable accounts only">
          {data.leaders.length === 0 ? <Empty>No profitable customers in the last 7 days.</Empty> : <div className="adm-table-wrap"><table className="adm-table">
            <thead><tr><th>Customer</th><th className="num">Trades</th><th className="num">Volume</th><th className="num">Net profit</th></tr></thead>
            <tbody>{data.leaders.map(leader => <tr key={leader.accountId}>
              <td>{leader.email}</td><td className="num">{leader.trades}</td><td className="num">{units(leader.volume)}</td>
              <td className="num adm-tone-positive">{signed(leader.net)}</td>
            </tr>)}</tbody>
          </table></div>}
        </Card>
      </div>
    </>}
  </>
}
