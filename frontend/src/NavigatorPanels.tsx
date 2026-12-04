import { ActiveTradeCards, TradeCloseDetails } from './ActiveTradeCards'
import { useEffect, useState } from 'react'
import { BookOpen, CircleHelp, GraduationCap, Headphones, Wallet, Target, Trophy } from 'lucide-react'
import { units, price, type Prediction, type Account } from './api'

const lessons = {
  'Reading a candle': 'Each candle shows the opening, highest, lowest and closing price for one interval. Its body spans the open and close. Its wick shows the full range.',
  'Fixed Time trades': 'Choose an amount and duration. Up predicts a higher price at expiry, and Down predicts a lower price. Your history shows the settled result.',
  'Conditional orders': 'Choose Order to enter by time or by price. Your available balance is checked again when the order triggers. Pending orders can be cancelled in Trades.',
}
export function HomePanel({account, trades}: {account?:Account; trades:Prediction[]}) {
  const today = new Date().toLocaleDateString('en-CA')
  const key = 'terminal-check-in:' + account?.email
  const [day, setDay] = useState(() => {try {return localStorage.getItem(key)} catch {return ''}})
  const settled = trades.filter(t => t.outcome !== 'OPEN')
  return <><h3>Tasks &amp; Rewards</h3><div className="nav-card"><Target/><strong>Complete your first Fixed Time trade</strong><progress max={1} value={settled.length ? 1 : 0}/><small>{settled.length ? 'Completed' : '0 of 1 completed'}</small></div>
    <div className="nav-card"><strong>Daily check-in</strong>{account ? <button disabled={day === today} onClick={()=>{try {localStorage.setItem(key,today)} catch { /* Session-only check-in */ } setDay(today)}}>{day === today ? 'Checked in today' : 'Check in today'}</button> : <a href="/login">Sign in to check in</a>}</div>
    <h3>Skill Hub</h3>{Object.entries(lessons).map(([title,body])=><details key={title}><summary>{title}</summary><p>{body}</p></details>)}</>
}
export function FundedPanel() {
  return <><p>How a funded assessment works</p>{([[Wallet,'Choose an account size'],[Target,'Complete the trading assessment'],[Trophy,'Qualify for a funded account']] as const).map(([IconValue,title],i)=>{
    const Icon = IconValue
    return <div className="nav-card" key={i}><Icon size={18}/><small>Step {i+1}</small><strong>{String(title)}</strong></div>
  })}<details><summary>Enrollment availability</summary><p>Enrollment is currently closed. Assessment terms and account sizes will be available here when the program opens.</p></details></>
}
const help = [
  {name:'Support',Icon:Headphones,body:'For sign-in issues, check your email and password. For account access and sessions, open your profile.'},
  {name:'Help Center',Icon:CircleHelp,body:'Your wallet contains your balance, deposits, withdrawals and transaction history. Open the balance in the header to view activity.'},
  {name:'Trading Glossary',Icon:BookOpen,body:'Entry is the price when a trade opens. Expiry is when it settles. Payout rate determines potential profit on a winning trade.'},
  {name:'Trading Tutorials',Icon:GraduationCap,body:lessons['Fixed Time trades']},
]
export function HelpPanel() {
  const [selected,setSelected] = useState('')
  const article = help.find(item=>item.name===selected)
  if(article) return <><button onClick={()=>setSelected('')}>← All help topics</button><h3>{article.name}</h3><p>{article.body}</p>{selected==='Support' && <a href={import.meta.env.VITE_SUPPORT_URL || '/profile'}>{import.meta.env.VITE_SUPPORT_URL ? 'Contact support' : 'Open profile'}</a>}</>
  return <div className="help-topics">{help.map(({name,Icon})=><button key={name} onClick={()=>setSelected(name)}><Icon size={21}/>{name}</button>)}</div>
}
export type QueuedOrder = {id:number; instrument:string; mode:string; target:number; status:string; reason:string; tradeId:number|null}
export function TradesPanel({trades,orders,cancel,explore,offset,section,select,mobile}: {mobile?:boolean;section:string; select:(s:string)=>void; trades:Prediction[];orders:QueuedOrder[];cancel:(id:number)=>void;explore:()=>void;offset:number}) {
  const [now,setNow] = useState(Date.now)
  const active = trades.filter(t=>t.outcome==='OPEN')
  const pending = orders.filter(o=>o.status==='Pending')
  const ticking = section==='Active' && active.length>0
  useEffect(()=>{if(!ticking)return
    const timer = window.setInterval(()=>setNow(Date.now()),250)
    return ()=>clearInterval(timer)
  },[ticking])
  const shown = section==='Active' ? active : section==='History' ? trades.filter(t=>t.outcome!=='OPEN') : []
  const queued = section==='Pending' ? pending : section==='History' ? orders.filter(o=>o.status!=='Pending') : []
  return <><div className="drawer-tabs">{['Active','Pending','History'].map(s=><button key={s} aria-pressed={s===section} onClick={()=>select(s)}>{s}</button>)}</div>
    {mobile && section==='Active' ? <ActiveTradeCards trades={trades} offset={offset}/> : shown.map(t=><div className="nav-card" key={t.id}><strong>{t.instrument} <span className="record-account-badge">{t.accountType.toUpperCase()}</span> · {t.direction}</strong><small>{units(t.stake)} · {t.outcome==='OPEN' ? Math.max(0, Math.ceil((Date.parse(t.expiresAt)-now-offset)/1000))+'s remaining' : (t.outcome==='SOLD'?'Sold early':t.outcome)+' · Net '+units(t.credit-t.stake)}</small>{mobile && t.outcome!=='OPEN' && <TradeCloseDetails trade={t}/>}</div>)}
    {queued.map(o=><div className="nav-card" key={o.id}><strong>{o.instrument} · {o.status}</strong><small>{o.mode==='time'?new Date(o.target*1000).toLocaleString():price(o.target,o.instrument)} {o.reason}</small>{o.status==='Pending'&&<button onClick={()=>cancel(o.id)}>Cancel order</button>}</div>)}
    {!(mobile && section==='Active')&&!shown.length&&!queued.length&&<><p>{section==='History'?'Your settled trades and completed orders will appear here.':section==='Pending'?'No pending orders.':'No active Fixed Time trades.'}</p><button onClick={explore}>Explore assets</button></>}</>
}
