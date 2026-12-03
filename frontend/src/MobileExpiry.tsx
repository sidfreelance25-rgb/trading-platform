import { useRef, useState } from 'react'

const timers = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200]
const minutes = [1, 2, 3, 4, 5, 10, 15, 30, 45, 60, 120, 240]
const clock = new Intl.DateTimeFormat(undefined, {hour:'2-digit', minute:'2-digit', hourCycle:'h23'})
const pad = (n:number) => String(n).padStart(2, '0')
function timerText(s:number) {
  return (s >= 3600 ? Math.floor(s/3600) + ':' : '') + pad(Math.floor(s/60)%60) + ':' + pad(s%60)
}

export function MobileExpiry({duration, expiry, now, pending, mode, onMode, onSelect}: {
  duration:number; expiry:number|null; now:()=>number; pending:boolean
  mode: 'Timer' | 'Time'; onMode: (mode: 'Timer' | 'Time') => void
  onSelect:(seconds:number, expiry:number|null)=>void
}) {
  const panel = useRef<HTMLDivElement>(null)
  const [base,setBase] = useState(0)
  const [manual,setManual] = useState(false)
  const [draft,setDraft] = useState('')
  const [error,setError] = useState('')
  function choose(seconds:number, end:number|null) {
    if (!Number.isInteger(seconds) || seconds < 5 || seconds > 14400) {
      setError('Choose an expiry between 5 seconds and 4 hours from opening.')
      return
    }
    onSelect(seconds,end)
    panel.current?.hidePopover()
  }
  function changeMode(value:'Timer'|'Time') {
    onMode(value)
    setManual(false)
    setError('')
    setDraft('')
  }
  return <>
    <button type="button" className="expiry-trigger" popoverTarget="expiry-options" onClick={e=>{
      setManual(false)
      setError('')
      setDraft('')
      setBase(now())
      const rect=e.currentTarget.getBoundingClientRect()
      if(panel.current) {
        panel.current.style.left=Math.max(4,rect.left)+'px'
        panel.current.style.bottom=(innerHeight-rect.top+4)+'px'
        panel.current.style.maxHeight=Math.max(100,rect.top-(visualViewport?.offsetTop ?? 0)-6)+'px'
      }
    }}><small>{mode}</small><strong>{mode === 'Time' ? (expiry ? clock.format(expiry*1000) : 'Select time') : timerText(duration)}</strong></button>
    <div id="expiry-options" ref={panel} popover="auto" className="expiry-options" role="dialog" aria-label="Trade expiry">
      <div className="expiry-modes">{(['Timer','Time'] as const).map(value=><button key={value} type="button"
        disabled={value==='Time' && pending} aria-pressed={mode===value} onClick={()=>changeMode(value)}>{value}</button>)}</div>
      <div className="expiry-presets">{(mode==='Timer'?timers:minutes).map(n=>{
        const firstMinute = Math.floor((base + 5000) / 60000)
        const lastMinute = Math.floor(base / 60000) + 240
        const end = Math.min(firstMinute + n, lastMinute) * 60
        return <button type="button" key={n} aria-pressed={mode==='Time'?expiry===end:duration===n}
          onClick={()=>mode==='Timer'?choose(n,null):choose(Math.floor((end*1000-now())/1000),end)}>
          {mode==='Timer'?timerText(n):clock.format(end*1000)}</button>
      })}</div>
      {manual ? <form onSubmit={e=>{
        e.preventDefault()
        if(mode==='Timer') return choose(Number(draft),null)
        const [h,m]=draft.split(':').map(Number)
        const end=new Date(now())
        end.setHours(h,m,0,0)
        if(end.getTime()<=now()) end.setDate(end.getDate()+1)
        choose(Math.floor((end.getTime()-now())/1000),end.getTime()/1000)
      }}><label>{mode==='Timer'?'Seconds':'Local expiry time'}<input required type={mode==='Timer'?'number':'time'}
        min={mode==='Timer'?5:undefined} max={mode==='Timer'?14400:undefined} value={draft} onChange={e=>setDraft(e.target.value)}/></label>
        <button>Apply</button></form> : <button type="button" onClick={()=>setManual(true)}>Set manually</button>}
      {error && <small role="alert">{error}</small>}
    </div>
  </>
}
