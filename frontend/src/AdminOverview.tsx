import { useCallback, useEffect, useState } from 'react'
import { Activity, Coins, RefreshCw, TrendingUp, UserPlus, Users, Wifi } from 'lucide-react'
import { api, errorText, units } from './api'
import { Alert, Badge, Card, Kpi, PageHeader, percent, signed, tone, whenText } from './adminUi'

type Daily = { day: string; trades: number; volume: number; result: number }
type MarketStat = { instrument: string; name: string; trades: number; volume: number; result: number }
type Overview = {
  customers: number; suspended: number; openTrades: number; overdueTrades: number; activeSockets: number; socketCapacity: number
  liability: number; openStake: number; newRegistered24h: number; newGuests24h: number; activeTraders24h: number
  trades24h: number; volume24h: number; result24h: number; wins24h: number; settled24h: number
  daily: Daily[]; markets: MarketStat[]; serverTime: string; calibrationStart: number
}

export function AdminOverview({ onOpen }: { onOpen: (section: 'risk' | 'markets' | 'users') => void }) {
  const [data, setData] = useState<Overview>()
  const [error, setError] = useState('')
  const [loadedAt, setLoadedAt] = useState<Date>()

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      setData(await api<Overview>('/admin/overview', { signal }))
      setLoadedAt(new Date())
      setError('')
    } catch (failure) {
      if (!signal?.aborted) setError(errorText(failure))
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    const timer = setInterval(() => void load(controller.signal), 30000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [load])

  const maxVolume = Math.max(1, ...(data?.daily.map(day => day.volume) ?? []))
  const maxMarket = Math.max(1, ...(data?.markets.map(market => market.volume) ?? []))
  const winRate = data ? percent(data.wins24h, data.settled24h) : 0
  const socketLoad = data ? percent(data.activeSockets, data.socketCapacity) : 0

  return <>
    <PageHeader title="Operations overview" subtitle="Live view of customers, trading activity and platform health."
      actions={<>
        {loadedAt && <span className="adm-muted">Updated {loadedAt.toLocaleTimeString()}</span>}
        <button type="button" className="secondary-button" onClick={() => void load()}><RefreshCw size={15}/> Refresh</button>
      </>}/>
    {error && <Alert kind="error">{error}</Alert>}
    {!data && !error && <p role="status" className="adm-muted">Loading dashboard…</p>}
    {data && <>
      <div className="adm-kpis">
        <Kpi label="Customers" value={data.customers.toLocaleString()} icon={<Users size={16}/>}
          sub={data.suspended ? data.suspended + ' suspended' : 'No suspended accounts'}/>
        <Kpi label="New in 24h" value={(data.newRegistered24h + data.newGuests24h).toLocaleString()} icon={<UserPlus size={16}/>}
          sub={data.newRegistered24h + ' registered · ' + data.newGuests24h + ' demo guests'}/>
        <Kpi label="Active traders 24h" value={data.activeTraders24h.toLocaleString()} icon={<Activity size={16}/>}
          sub={data.trades24h.toLocaleString() + ' trades placed'}/>
        <Kpi label="Volume 24h" value={units(data.volume24h)} icon={<Coins size={16}/>} sub="Virtual units staked"/>
        <Kpi label="Platform result 24h" value={signed(data.result24h)} valueTone={tone(data.result24h)} icon={<TrendingUp size={16}/>}
          sub={data.settled24h ? 'Customer win rate ' + winRate + '%' : 'No settled trades yet'}/>
        <Kpi label="Wallet liability" value={units(data.liability)} sub="Total customer balances"/>
      </div>

      <div className="adm-grid adm-grid-main">
        <Card title="Trading volume" hint="Virtual units staked per day, last 7 days (UTC)">
          <div className="adm-bars" role="img" aria-label={'Daily trading volume: ' + data.daily.map(day => day.day + ' ' + units(day.volume)).join(', ')}>
            {data.daily.map(day => <div className="adm-bar" key={day.day} title={day.day + ' · ' + day.trades + ' trades · ' + units(day.volume) + ' staked'}>
              <span className="adm-bar-value">{day.volume ? units(day.volume) : ''}</span>
              <div className="adm-bar-track"><i style={{ height: Math.max(day.volume ? 4 : 0, (day.volume / maxVolume) * 100) + '%' }}/></div>
              <span className="adm-bar-label">{new Date(day.day + 'T00:00:00Z').toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</span>
              <span className={'adm-bar-result adm-tone-' + tone(day.result)}>{day.trades ? signed(day.result) : '—'}</span>
            </div>)}
          </div>
          <p className="adm-footnote">Figure under each day is the platform result: stakes collected minus customer payouts on settled trades.</p>
        </Card>

        <Card title="Needs attention">
          <ul className="adm-list">
            <li><span>Overdue settlements</span>{data.overdueTrades
              ? <Badge tone="negative">{data.overdueTrades} overdue</Badge> : <Badge tone="positive">All on time</Badge>}</li>
            <li><span>Open trades</span><strong>{data.openTrades.toLocaleString()} · {units(data.openStake)}</strong></li>
            <li><span>Suspended customers</span>{data.suspended ? <Badge tone="warning">{data.suspended}</Badge> : <Badge>None</Badge>}</li>
            <li><span>Live connections</span><strong>{data.activeSockets} / {data.socketCapacity}</strong></li>
          </ul>
          <div className="adm-meter" aria-hidden="true"><i className={socketLoad > 80 ? 'warn' : ''} style={{ width: socketLoad + '%' }}/></div>
          <div className="adm-shortcuts">
            <button type="button" className="secondary-button" onClick={() => onOpen('risk')}>Open risk desk</button>
            <button type="button" className="secondary-button" onClick={() => onOpen('markets')}>Review markets</button>
          </div>
        </Card>
      </div>

      <div className="adm-grid adm-grid-even">
        <Card title="Top markets" hint="By volume, last 7 days">
          {data.markets.length === 0 ? <p className="adm-muted">No trades in the last 7 days.</p> : <ol className="adm-rank">
            {data.markets.map(market => <li key={market.instrument}>
              <div className="adm-rank-row"><strong>{market.name}</strong>
                <span>{units(market.volume)} <small>· {market.trades} trades</small></span></div>
              <div className="adm-meter"><i style={{ width: (market.volume / maxMarket) * 100 + '%' }}/></div>
              <small className={'adm-tone-' + tone(market.result)}>Platform result {signed(market.result)}</small>
            </li>)}
          </ol>}
        </Card>

        <Card title="System status">
          <ul className="adm-list">
            <li><span>API and database</span><Badge tone="positive"><Wifi size={12}/> Operational</Badge></li>
            <li><span>Settlement engine</span>{data.overdueTrades ? <Badge tone="negative">Delayed</Badge> : <Badge tone="positive">Healthy</Badge>}</li>
            <li><span>Price model</span><strong>OTC synthetic</strong></li>
            <li><span>Calibrated since</span><strong>{data.calibrationStart ? whenText(new Date(data.calibrationStart * 1000).toISOString()) : '—'}</strong></li>
            <li><span>Server time</span><strong>{whenText(data.serverTime)}</strong></li>
          </ul>
          <button type="button" className="secondary-button" onClick={() => onOpen('users')}>Manage customers</button>
        </Card>
      </div>
    </>}
  </>
}
