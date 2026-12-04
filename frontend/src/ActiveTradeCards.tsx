import { useEffect, useRef, useState } from 'react'
import { api, APIError, errorText, price, pricePrecision, requestId, units, type Prediction } from './api'

type Quote = {tradeId:number; current:number; projected:number; status:string; token?:string; credit:number; deadline:string}
type Confirmation = {kind:'sell'; quote:Quote} | {kind:'double'; key:string}
const local = (timestamp:string) => new Date(timestamp).toLocaleTimeString()
const signed = (minor:number) => (minor > 0 ? '+' : '') + units(minor)
function difference(trade:Prediction, value:number) {
  const step = 10 ** (5 - pricePrecision(trade.instrument))
  return Math.round(value / step) - Math.round(trade.entry / step)
}
export function TradeRow({trade, net, timing}: {trade:Prediction; net?:number; timing:string}) {
  return <span className="trade-row">
    <span className="trade-symbol" aria-hidden="true">$</span>
    <span className="trade-row-info">
      <span className="trade-row-meta"><span>{trade.instrument.replace(/^([A-Z]{3})([A-Z]{3})-OTC$/, '$1/$2 OTC')} · {trade.payoutBps/100}%</span><span>{timing}</span></span>
      <span className="trade-row-values"><span className={trade.direction==='UP'?'positive':'negative'}>{units(trade.stake)} {trade.direction==='UP'?'↑':'↓'}</span>
        <b className={net === undefined || net === 0 ? '' : net > 0 ? 'positive' : 'negative'}>{net === undefined ? '—' : signed(net)}</b></span>
      <small className="record-account-badge">{trade.accountType.toUpperCase()}</small>
    </span>
  </span>
}
export function TradeCloseDetails({trade:t}:{trade:Prediction}) {
  return <>
    <p>#{t.id} · Opened {local(t.entryAt ?? new Date(t.entrySecond*1000).toISOString())} at {price(t.entry,t.instrument)}</p>
    {t.exit!==null && <p>Closed {local(t.settledAt ?? t.expiresAt)} at {price(t.exit,t.instrument)} · Difference {difference(t,t.exit)} points</p>}
    <p>Wallet credit {units(t.credit)}</p>
  </>
}
export function ActiveTradeCards({trades,offset,compact=false}:{trades:Prediction[];offset:number;compact?:boolean}) {
  const active=trades.filter(t=>t.outcome==='OPEN')
  const ids=active.map(t=>t.id).join(',')
  const [quotes,setQuotes]=useState<Quote[]>([])
  const [clock,setClock]=useState(Date.now)
  useEffect(()=>{
    if(!ids){setQuotes([]);return}
    const controller=new AbortController()
    let timer=0
    async function refresh(){
      try {
        const next=await api<Quote[]>('/sale-quotes',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(3000)])})
        if(!controller.signal.aborted)setQuotes(next)
      }catch{if(!controller.signal.aborted)setQuotes([])}
      if(!controller.signal.aborted)timer=window.setTimeout(refresh,800)
    }
    void refresh()
    const tick=window.setInterval(()=>setClock(Date.now()),250)
    return ()=>{controller.abort();clearTimeout(timer);clearInterval(tick)}
  },[ids])
  return <section className="active-trade-list"><h3>{compact?'Active':'Active trades · '+active.length}</h3>
    {active.map(t=><TradeCard key={t.id} trade={t} compact={compact} quote={quotes.find(q=>q.tradeId===t.id)} now={clock+offset}/>)}
    {!active.length && <p className="trade-empty">{compact?'No active trades on this account':'No active Fixed Time trades.'}</p>}
  </section>
}
function TradeCard({trade:t,quote:q,now,compact}:{compact:boolean;trade:Prediction;quote?:Quote;now:number}) {
  const [confirm,setConfirm]=useState<Confirmation>()
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const locked=useRef(false)
  const [sold,setSold]=useState(false)
  const remaining=Math.max(0,Math.ceil((Date.parse(t.expiresAt)-now)/1000))
  const available=q?.token && Date.parse(q.deadline)>now && remaining>0
  async function execute(){
    if(!confirm||locked.current)return
    locked.current=true;setBusy(true);setMessage('')
    try{
      if(confirm.kind==='sell'){
        await api('/predictions/'+t.id+'/sell',{method:'POST',body:JSON.stringify({token:confirm.quote.token})})
        setSold(true);setMessage('Sold early · wallet credit '+units(confirm.quote.credit))
      }else{
        const opened=await api<Prediction>('/predictions',{method:'POST',body:JSON.stringify({parentId:t.id,requestKey:confirm.key,instrument:t.instrument,direction:t.direction,stake:t.stake,duration:t.duration})})
        setMessage('Opened trade #'+opened.id)
      }
      setConfirm(undefined)
    }catch(err){setMessage(errorText(err));if(err instanceof APIError && err.status<500)setConfirm(undefined)}
    finally{locked.current=false;setBusy(false)}
  }
  const content = <>
    <strong>{t.instrument} <span className="record-account-badge">{t.accountType.toUpperCase()}</span> · {t.direction} · {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</strong>
    <small>Stake {units(t.stake)} · Payout rate {t.payoutBps/100}%</small>
    {q && q.current>0 && <small>Return if expiry were now {units(q.projected)}</small>}
    <details><summary>Trade #{t.id}</summary>
      <p>Entry {price(t.entry,t.instrument)}{q && q.current>0 && <> · Current {price(q.current,t.instrument)} · Difference {difference(t,q.current)} points · {q.current===t.entry?'At entry':(q.current>t.entry)===(t.direction==='UP')?'Ahead':'Behind'}</>}</p>
      <p>Opened {local(t.entryAt ?? new Date(t.entrySecond*1000).toISOString())} · Expires {local(t.expiresAt)} · {t.duration}s</p>
    </details>
    {!sold && !confirm && <>
      {available ? <button onClick={()=>{setMessage('');setConfirm({kind:'sell',quote:q!})}}>Sell now · {units(q!.credit)}</button> : <small>{!remaining?'Awaiting settlement':q?.status==='Early sale closed'?'Early sale closed':q?.token?'Updating offer':'Pricing unavailable'}</small>}
      {!!remaining && <button onClick={()=>{setMessage('');setConfirm({kind:'double',key:requestId()})}}>Double up · {units(t.stake)}</button>}
    </>}
    {confirm && <div className="trade-confirm">
      {confirm.kind==='sell'? <p>Receive {units(confirm.quote.credit)} · Net {signed(confirm.quote.credit-t.stake)}</p> :
        <p>Open another {t.direction} trade on {t.instrument} for {units(t.stake)} at the current server price, expiring {t.duration}s after entry.</p>}
      {confirm.kind==='sell' && Date.parse(confirm.quote.deadline)<=now ?
        <button disabled={busy} onClick={()=>setConfirm(undefined)}>Offer expired · Review current offer</button> :
        <button disabled={busy || !remaining} onClick={()=>void execute()}>Confirm {confirm.kind==='sell'?'sale':'double up'}</button>}
      <button disabled={busy} onClick={()=>setConfirm(undefined)}>Cancel</button>
    </div>}
    {message && <small role="status">{message}</small>}
  </>
  if (compact) return <details className="trade-record"><summary><TradeRow trade={t}
    timing={remaining+'s left'} net={q && q.current>0 ? q.projected-t.stake : undefined}/></summary>
    <div className="trade-record-details">{content}</div></details>
  return <article className="nav-card">{content}</article>
}
