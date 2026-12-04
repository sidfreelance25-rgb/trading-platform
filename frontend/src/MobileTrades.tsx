import { useEffect, useRef, useState } from 'react'
import { ActiveTradeCards, TradeCloseDetails, TradeRow } from './ActiveTradeCards'
import { price, units, type Prediction } from './api'
import type { QueuedOrder } from './NavigatorPanels'
import './mobileTrades.css'

type Props = {trades: Prediction[]; orders: QueuedOrder[]; offset: number; historyFirst: boolean; cancel: (id:number)=>void}

export function MobileTrades({trades, orders, offset, historyFirst, cancel}: Props) {
  const [expanded, setExpanded] = useState(historyFirst)
  const [hidden, setHidden] = useState<Set<number>>(new Set())
  const historyHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (historyFirst) historyHeading.current?.scrollIntoView({block:'start'})
  }, [historyFirst])
  const settled = trades.filter(t => t.outcome !== 'OPEN').sort((a,b) =>
    Date.parse(b.settledAt ?? b.expiresAt) - Date.parse(a.settledAt ?? a.expiresAt))
  const visible = settled.filter(t => !hidden.has(t.id))
  const net = settled.reduce((sum,t) => sum + t.credit - t.stake, 0)
  const wins = settled.filter(t => t.credit > t.stake).length
  const pending = orders.filter(o => o.status === 'Pending')
  const completed = orders.filter(o => o.status !== 'Pending')
  return <>
    <nav className="trade-products" aria-label="Trade products">
      <span aria-current="page">Fixed Time</span><button disabled>Forex</button><button disabled>Stocks</button>
    </nav>
    <div className="trade-overview">
      <dl aria-label="Recent settled trade statistics" className="trade-stats">
        <div><dt>Trades</dt><dd>{settled.length}</dd></div>
        <div><dt>Win rate</dt><dd>{settled.length ? Math.round(wins / settled.length * 100) + '%' : '—'}</dd></div>
        <div><dt>Net P/L</dt><dd className={net > 0 ? 'positive' : net < 0 ? 'negative' : ''}>{net > 0 ? '+' : ''}{units(net)}</dd></div>
      </dl>
      <ActiveTradeCards trades={trades} offset={offset} compact/>
      <section>
        <div className="trade-section-head"><h3 ref={historyHeading}>History</h3>
          {visible.length > 5 && <button onClick={()=>setExpanded(!expanded)}>{expanded ? 'Show less' : 'Show all'}</button>}
        </div>
        {(expanded ? visible : visible.slice(0,5)).map(t =>
          <details key={t.id} className="trade-record"><summary>
            <TradeRow trade={t} net={t.credit-t.stake} timing={t.duration+'s · '+new Date(t.settledAt ?? t.expiresAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}/>
          </summary><div className="trade-record-details"><strong>{({WIN:'Won',LOSS:'Lost',REFUND:'Refunded',SOLD:'Sold early',OPEN:'Open'})[t.outcome]}</strong>
            <TradeCloseDetails trade={t}/></div></details>)}
        {!visible.length && <p className="trade-empty">{hidden.size ? 'History cleared from this view.' : 'No trades yet.'}</p>}
        {settled.length > 0 && <button className="trade-clear" onClick={()=>setHidden(hidden.size ? new Set() : new Set(settled.map(t=>t.id)))}>
          {hidden.size ? 'Restore history' : 'Clear history'}</button>}
      </section>
      <details className="trade-orders"><summary>Pending orders · {pending.length}</summary>
        {pending.length ? pending.map(o=><div key={o.id}><strong>{o.instrument}</strong>
          <p>{o.mode==='time' ? new Date(o.target*1000).toLocaleString() : price(o.target,o.instrument)}</p>
          <button onClick={()=>cancel(o.id)}>Cancel order</button></div>) : <p>No pending orders.</p>}
      </details>
      {completed.length > 0 && <details className="trade-orders"><summary>Completed orders · {completed.length}</summary>
        {completed.map(o=><p key={o.id}>{o.instrument} · {o.status} · {o.mode==='time' ? new Date(o.target*1000).toLocaleString() : price(o.target,o.instrument)} {o.reason}</p>)}</details>}
    </div>
  </>
}
