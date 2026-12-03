import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Star, X } from 'lucide-react'
import type { Instrument } from './api'

const groups = {currencies:'Currencies', crypto:'Crypto', commodities:'Commodities', stocks:'Stocks'} as const
const normalize = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '')

const flags = import.meta.glob<string>('./assets/flags/*.svg', { eager: true, query: '?no-inline', import: 'default' })

function PairFlags({ market }: { market: Instrument }) {
  if ((market.category ?? 'currencies') !== 'currencies') return null
  const currencies = market.name.split('/').map(code => code.trim())
  const icons = currencies.map(code => flags['./assets/flags/' + code.slice(0, 2).toLowerCase() + '.svg'])
  if (icons.length !== 2 || icons.some(icon => !icon)) return null
  return <span className="pair-flags" aria-hidden="true">{icons.map((icon, index) =>
    <img key={currencies[index]} src={icon} width="18" height="18" alt="" />
  )}</span>
}

export function MarketPicker({owner, instrument, markets, choose, inline = false}: {inline?:boolean; owner:string; instrument:Instrument; markets:Instrument[]; choose:(id:string)=>void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const key = 'market-pins:' + owner
  const [pins,setPins] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '[]')
      return Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []
    } catch { return [] }
  })
  useEffect(() => {
    function sync(event: Event) {
      const detail = (event as CustomEvent<{key:string; pins:string[]}>).detail
      if (detail.key === key) setPins(detail.pins)
    }
    window.addEventListener('market-pins', sync)
    return () => window.removeEventListener('market-pins', sync)
  }, [key])
  const [category,setCategory] = useState<keyof typeof groups>('currencies')
  const [query,setQuery] = useState('')
  const [onlyPins,setOnlyPins] = useState(false)
  const visible = markets.filter(m => (m.category ?? 'currencies') === category &&
    normalize(m.id).includes(normalize(query)) && (!onlyPins || pins.includes(m.id)))
    .sort((a,b) => Number(pins.includes(b.id))-Number(pins.includes(a.id)) || a.name.localeCompare(b.name))
  function pin(id:string) {
    const next = pins.includes(id) ? pins.filter(p => p !== id) : [...pins,id]
    setPins(next)
    window.dispatchEvent(new CustomEvent('market-pins', {detail:{key, pins:next}}))
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Keep session pins when storage is unavailable. */ }
  }
  const list = (
      <section>
        {!inline && <header><h2>Select trade pair</h2><button aria-label="Close market picker" onClick={()=>dialog.current?.close()}><X size={18}/></button></header>}
        <nav aria-label="Market categories">{(Object.keys(groups) as (keyof typeof groups)[]).map(id=><button key={id} aria-pressed={category===id} onClick={()=>setCategory(id)}>{groups[id]}</button>)}</nav>
        <div className="market-search"><input autoFocus type="search" aria-label="Search markets" placeholder="Search markets" value={query} onChange={e=>setQuery(e.target.value)}/><button aria-pressed={onlyPins} onClick={()=>setOnlyPins(!onlyPins)}>Pinned ({pins.length})</button></div>
        <div className="pair-head"><span>Instrument</span><span>24h change</span><span>Payout</span></div>
        <div className="pair-list">{visible.map(m=><div className="pair-row" key={m.id}>
          <button aria-label={(pins.includes(m.id)?'Unpin ':'Pin ')+m.name} aria-pressed={pins.includes(m.id)} onClick={()=>pin(m.id)}><Star size={16} fill={pins.includes(m.id)?'currentColor':'none'}/></button>
          <button aria-label={'Select '+m.name} onClick={()=>{choose(m.id);dialog.current?.close()}}><strong><PairFlags market={m}/>{m.name} <small>{m.enabled?'OTC':'Paused'}</small></strong>
          <span className={(m.change24h ?? 0)<0?'negative':'positive'}>{m.change24h==null?'—':m.change24h.toLocaleString(undefined,{signDisplay:'exceptZero',minimumFractionDigits:2,maximumFractionDigits:2})+'%'}</span><span>{m.payoutBps/100}%</span></button>
        </div>)}{!visible.length && <p>No matching markets.</p>}</div>
      </section>
  )
  if (inline) return <div className="market-picker drawer-market">{list}</div>
  return <>
    <button className="market-trigger" aria-label="Market" aria-haspopup="dialog" onClick={e=>{
      const box = e.currentTarget.getBoundingClientRect()
      const panel = dialog.current!
      panel.style.left = Math.max(8, Math.min(box.left, innerWidth-528))+'px'
      panel.style.top = Math.max(8,Math.min(box.bottom+6,innerHeight*.32))+'px'
      setQuery(''); setCategory(instrument.category ?? 'currencies'); panel.showModal()
    }}><PairFlags market={instrument}/>{instrument.name}<ChevronDown size={15}/></button>
    <dialog ref={dialog} aria-label="Select trade pair" className="market-picker" onClick={e=>{if(e.target===dialog.current && !e.currentTarget.querySelector('section')?.contains(e.target as Node)) dialog.current.close()}}>
      {list}

    </dialog>
  </>
}
