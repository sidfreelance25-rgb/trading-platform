import { specs, defaults, type Preferences } from './indicators'
import { StudySettings } from './StudySettings'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, X, ChartCandlestick, Activity, Pencil, Ellipsis, BriefcaseBusiness, ChevronsRight } from 'lucide-react'
import {
  api,
  pricePrecision,
  socket,
  type Instrument,
  type Prediction,
  type Candle,
  type MarketTick
} from './api'
import { MarketPicker } from './MarketPicker'
import { canvas } from './chartCanvas'
import { ticksPerSecond, tickMs, ChartData, type Bar, type Tick, type Style } from './chartData'
import './chart.css'

type Props = {
  accountId?: string
  accountType?: 'demo' | 'real'
  pinOwner: string
  instrument: Instrument
  markets: Instrument[]
  predictions: Prediction[]
  onMarketChange: (id: string) => void
  onClock: (offset: number) => void
  onStatus: (live: boolean) => void
  onQuote: (id: string, price: number) => void
  mobileHistory?: ReactNode
  previewDuration?: number
  previewExpiry?: number
  analysis?: {host:HTMLElement | null; selected:string | null; select:(name:'Indicators'|'Drawing tools'|null)=>void}
  demo?: boolean
  light?: boolean
  feedUrl?: string
}
export const intervals = [5, 10, 15, 30, 60, 120, 180, 300, 600, 900, 1800, 3600, 14400, 86400]
export const intervalLabel = (seconds: number) =>
  seconds < 60 ? seconds + 's' : seconds < 3600 ? seconds / 60 + 'm' : seconds < 86400 ? seconds / 3600 + 'h' : seconds / 86400 + 'd'
function fromServer(c: Candle, v: number): Bar {
  return { t: c.time * 1000, o: c.open / 1e5, c: c.close / 1e5, l: c.low / 1e5, h: c.high / 1e5, v }
}
type History = { sequence: number; candles: Candle[] }
export function MarketChart({
  accountId, accountType, pinOwner,
  instrument,
  markets,
  predictions,
  onMarketChange,
  onClock,
  onStatus,
  onQuote,
  demo,
  light,
  feedUrl, analysis, mobileHistory, previewDuration, previewExpiry
}: Props) {
  type Menu = 'Candle interval' | 'Chart style' | 'Indicators' | 'Drawing tools'
  const [localMenu, setLocalMenu] = useState<Menu | null>(null)
  const externalSide = analysis?.selected === 'Indicators' || analysis?.selected === 'Drawing tools'
  const menu = externalSide ? analysis.selected as Menu : localMenu
  function setMenu(next: Menu | null) {
    if (analysis && (next === 'Indicators' || next === 'Drawing tools')) {
      setLocalMenu(null)
      analysis.select(next)
    } else {
      if (externalSide) analysis?.select(null)
      setLocalMenu(next)
    }
  }
  const [panelTitle, setPanelTitle] = useState<'Indicators' | 'Drawing tools'>('Indicators')
  const [search, setSearch] = useState('')
  const toolbar = useRef<HTMLDivElement>(null)
  const [overlay, setOverlay] = useState<'tools' | 'history' | null>(null)
  const sheet = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const historyToggle = useRef<HTMLButtonElement>(null)
  const side = menu === 'Indicators' || menu === 'Drawing tools'
  function toggleMenu(next: Menu) {
    if (next === 'Indicators' || next === 'Drawing tools') setPanelTitle(next)
    setMenu(menu === next ? null : next)
    setSearch('')
  }
  useEffect(() => {
    if (!menu && !overlay) return
    function closeOutside(event: PointerEvent) {
      if (toolbar.current?.contains(event.target as Node) || sheet.current?.contains(event.target as Node)) return
      if (overlay || !side) { setOverlay(null); setMenu(null) }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (overlay) {
          (overlay === 'tools' ? toggle : historyToggle).current?.focus()
          setOverlay(null)
        } else toolbar.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus()
        setMenu(null)
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('keydown', escape) }
  }, [menu, side, overlay])
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<ReturnType<typeof canvas> | null>(null)
  const [interval, setInterval] = useState(60),
    [style, setStyle] = useState<Style>('Candlestick')
  const [preferences,setPreferences] = useState<Preferences>({})
  const [editing,setEditing] = useState('')
  const edited = specs.find(s=>s.name===editing)
  const [indicators, setIndicators] = useState<string[]>([]),
    [tool, setTool] = useState('pan')
  const [status, setStatus] = useState('Connecting')
  const [back, setBack] = useState(false),
    [notice, setNotice] = useState('')
  const active = useRef(new Set<number>())
  useEffect(() => {
    if (!host.current) return
    const data = new ChartData(interval),
      plot = canvas(host.current, data, pricePrecision(instrument.id), setBack, (p) =>
        setNotice('Price alarm · ' + p.toFixed(pricePrecision(instrument.id))), loadEarlier,
        accountId && accountType ? JSON.stringify(['price-alerts', accountId, accountType, instrument.id]) : undefined
      )
    engine.current = plot
    setStatus('Connecting')
    setNotice('')
    setBack(false)
    active.current.clear()
    const abort = new AbortController()
    let seq = 0,
      retry = 0,
      ws: WebSocket | undefined,
      demoTimer = 0,
      watchdog = 0
    const url = '/instruments/' + instrument.id + '/candles?rate=' + ticksPerSecond + '&interval=' + interval
    function apply(tick: Tick) {
      if (tick.seq <= seq) return
      seq = tick.seq
      data.tick(tick)
      const offset = (tick.sentAt ?? tick.ts) - Date.now()
      plot.update(tick.price, tick.ts, offset)
      onClock(offset)
      onQuote(instrument.id, tick.price * 1e5)
      onStatus(true)
      setStatus('Live')
    }
    let fetching = false
    async function loadEarlier() {
      if (demo || feedUrl || fetching || !data.bars.length || data.bars.length >= 3000) return
      fetching = true
      try {
        const before = data.bars[0].t / 1000
        const h = await api<History>(url.replace('?', '?before=' + before + '&'), { signal: abort.signal })
        const retained = data.bars.slice()
        data.bars = []
        data.columns = {}
        h.candles.forEach((c) => data.put(fromServer(c, interval * ticksPerSecond)))
        retained.forEach((b) => data.put(b))
        plot.update(data.bars.at(-1)!.c)
      } catch {
        if (!abort.signal.aborted) setNotice('Could not load earlier candles.')
      } finally {
        fetching = false
      }
    }
    function connect() {
      const resume = seq > 0 && (feedUrl || Date.now() / tickMs - seq < 4900)
      const current = feedUrl
        ? new WebSocket(feedUrl)
        : socket(
            '/ws/market/' + instrument.id + '?rate=' + ticksPerSecond + '&interval=' + interval + (resume ? '&after=' + seq : '')
          )
      ws = current
      let ready = Boolean(resume || feedUrl)
      const queue: Tick[] = []
      function fresh() {
        clearTimeout(watchdog)
        watchdog = window.setTimeout(() => current.close(), 8000)
      }
      function receive(t: Tick) {
        if (!feedUrl && seq && t.seq > seq + 1) {
          seq = 0
          current.close()
          return
        }
        apply(t)
      }
      current.onmessage = (e) => {
        if (abort.signal.aborted) return
        fresh()
        try {
          const msg = JSON.parse(e.data)
          if (feedUrl && 't' in msg) {
            data.put(msg as Bar)
            plot.update(msg.c)
            onQuote(instrument.id, msg.c * 1e5)
            onStatus(true)
            setStatus('Live')
            return
          }
          const m = msg as MarketTick
          const t: Tick =
            'seq' in msg
              ? msg
              : {
                  seq: m.sequence,
                  ts: m.serverTime,
                  sentAt: m.sentAt,
                  price: m.price / 1e5,
                  candle: fromServer(m.candle, m.sequence - m.candle.time * ticksPerSecond + 1)
                }
          if (ready) receive(t)
          else queue.push(t)
        } catch {
          current.close()
        }
      }
      current.onopen = async () => {
        fresh()
        if (ready) return
        try {
          const h = await api<History>(url, { signal: abort.signal })
          if (abort.signal.aborted || current.readyState !== 1) return
          for (const c of h.candles)
            data.put(fromServer(c, Math.min(interval * ticksPerSecond, h.sequence - c.time * ticksPerSecond + 1)))
          seq = h.sequence
          ready = true
          queue.forEach(receive)
        } catch {
          current.close()
        }
      }
      current.onclose = () => {
        clearTimeout(watchdog)
        if (!abort.signal.aborted) {
          plot.resetMotion()
          onStatus(false)
          setStatus('Reconnecting')
          retry = window.setTimeout(connect, 1000)
        }
      }
    }
    if (demo) {
      const step = interval * ticksPerSecond
      const now = Math.floor(Date.now() / tickMs)
      // Every timeframe samples the same path, including when a demo trade is open.
      const quoteAt = (n: number) =>
        1.09 + 0.002 * Math.sin(n / 370) + 0.0007 * Math.sin(n / 83) + 0.00015 * Math.cos(n / 17)
      const sample = Math.max(1, Math.floor(step / 300))
      for (let first = Math.floor(now / step) * step - 299 * step; first <= now; first += step) {
        const end = Math.min(first + step - 1, now)
        const bar = {
          t: first * tickMs,
          o: quoteAt(first),
          h: -Infinity,
          l: Infinity,
          c: quoteAt(end),
          v: end - first + 1
        }
        for (let n = first; n <= end; n += sample) {
          const p = quoteAt(n)
          bar.h = Math.max(bar.h, p)
          bar.l = Math.min(bar.l, p)
        }
        bar.h = Math.max(bar.h, bar.o, bar.c)
        bar.l = Math.min(bar.l, bar.o, bar.c)
        data.put(bar)
      }
      seq = now
      demoTimer = window.setInterval(() => {
        const end = Math.floor(Date.now() / tickMs)
        for (let n = Math.max(seq + 1, end - step); n <= end; n++)
          apply({ seq: n, price: quoteAt(n), ts: n * tickMs })
      }, tickMs)
    } else connect()
    return () => {
      abort.abort()
      clearInterval(demoTimer)
      clearTimeout(retry)
      clearTimeout(watchdog)
      ws?.close()
      plot.dispose()
      engine.current = null
      onStatus(false)
    }
  }, [instrument.id, interval, onClock, onQuote, onStatus, demo, light, feedUrl, accountId, accountType])
  useEffect(
    () => engine.current?.settings(style, indicators, preferences),
    [style, indicators, preferences, interval, instrument.id, light]
  )
  useEffect(() => engine.current?.preview(previewDuration, previewExpiry),
    [previewDuration, previewExpiry, interval, instrument.id, light])
  useEffect(() => engine.current?.tool(tool), [tool, interval, instrument.id, light])
  useEffect(() => {
    const current = predictions.filter((p) => p.instrument === instrument.id)
    engine.current?.trades(current)
    current
      .filter((t) => t.outcome !== 'OPEN' && active.current.has(t.id))
      .forEach((t) => engine.current?.result(t))
    active.current = new Set(current.filter((t) => t.outcome === 'OPEN').map((t) => t.id))
  }, [predictions, instrument.id, interval, light])
  const analysisContent = (
      <aside className="ec-analysis" aria-label={panelTitle}>
        {!analysis && <div className="ec-analysis-head"><strong>{panelTitle}</strong><button aria-label="Close panel" onClick={() => setMenu(null)}><X size={18}/></button></div>}
        {panelTitle === 'Indicators' ? <>
          {edited ? <StudySettings key={edited.id} spec={edited} settings={preferences[edited.name] ?? defaults(edited)}
            close={()=>setEditing('')} save={settings=>{
              setPreferences(old=>({...old,[edited.name]:settings}))
              setIndicators(old=>old.includes(edited.name)?old:[...old,edited.name])
              setEditing('')
            }}/> : <>
            <input type="search" aria-label="Search indicators" placeholder="Search indicators" value={search} onChange={e=>setSearch(e.target.value)}/>
            {['Volume',...specs.map(s=>s.name)].filter(name=>name.toLowerCase().includes(search.trim().toLowerCase())).map(name=>
              <div className="study-choice" key={name}><label>
                <input type="checkbox" checked={indicators.includes(name)} onChange={()=>setIndicators(prev=>prev.includes(name)?prev.filter(x=>x!==name):[...prev,name])}/>{name}
              </label>{name!=='Volume' && <button aria-label={'Settings for '+name} onClick={()=>setEditing(name)}>Settings</button>}</div>)}
            {!['Volume',...specs.map(s=>s.name)].some(name=>name.toLowerCase().includes(search.trim().toLowerCase())) && <p>No matching indicators</p>}
          </>}
        </> : <>
          {Object.entries({pan:'Pan',trend:'Draw trend line · two taps',alarm:'Add price alarm'}).map(([id,label])=>
            <button key={id} aria-pressed={tool===id} onClick={()=>{setTool(id);setMenu(null)}}>{label}{tool===id && <Check size={16}/>}</button>)}
          <button onClick={()=>engine.current?.clear()}>Clear alarms</button>
        </>}
      </aside>
  )
  const openTrades = predictions.filter(p => p.outcome === 'OPEN').length
  return (
    <section
      className="chart-panel panel ec-panel"
      data-panel-open={side && !analysis && !mobileHistory}
      data-connection={status}
      data-light={light}
      aria-label="Market price chart"
    >
      <div className="ec-analysis-slot" inert={!side} aria-hidden={!side}>
      {analysis ? (side && analysis.host && createPortal(analysisContent, analysis.host)) : !mobileHistory && analysisContent}
      </div>
      <div className="ec-stage">
        <div className="chart-canvas" ref={host} />
        {accountType && <span className="chart-account-badge">{accountType.toUpperCase()}</span>}
        {!mobileHistory && <div className="ec-pair">
          <MarketPicker key={pinOwner} owner={pinOwner} instrument={instrument} markets={markets} choose={onMarketChange}/>
        </div>}
        {back && (
          <button className="go-live" title="Go to latest candle" onClick={() => engine.current?.live()}>
            <ChevronsRight className="go-live-icon" size={20} aria-hidden="true" />
            <span className="go-live-label">Go to live</span>
          </button>
        )}
        {notice && (
          <button className="ec-notice" role="status" onClick={() => setNotice('')}>
            {notice} ×
          </button>
        )}
        <div ref={toolbar} className="ec-controls" role="group" aria-label="Chart controls">
          {mobileHistory && <>
            <button className="ec-control ec-launcher" ref={toggle} aria-label="Chart tools" aria-expanded={overlay==='tools'}
              onClick={()=>{
                const open = overlay!=='tools'
                setOverlay(open ? 'tools' : null)
                setMenu(open ? 'Candle interval' : null)
                setSearch('')
              }}><Ellipsis size={20}/>{overlay==='tools' && <span className="ec-mark" aria-hidden="true"><X size={10} strokeWidth={3}/></span>}</button>
            {overlay!=='tools' && <button className="ec-control ec-launcher" ref={historyToggle} aria-label="Recent trades" aria-expanded={overlay==='history'}
              onClick={()=>setOverlay(overlay==='history' ? null : 'history')}><BriefcaseBusiness size={18}/>{overlay==='history'
                ? <span className="ec-mark" aria-hidden="true"><X size={10} strokeWidth={3}/></span>
                : openTrades > 0 && <span className="ec-mark">{openTrades}</span>}</button>}
          </>}
          {(!mobileHistory || overlay==='tools') && (['Candle interval','Chart style','Indicators','Drawing tools'] as const).map((name,n)=>
            <button key={name} className="ec-control" title={name} aria-label={name} aria-expanded={menu===name}
              onClick={()=>toggleMenu(name)}>{[
                intervalLabel(interval), <ChartCandlestick size={17}/>, <Activity size={17}/>, <Pencil size={16}/>
              ][n]}</button>)}
          {mobileHistory && side && overlay==='tools' && <div className="ec-tool-options">{analysisContent}</div>}
          {menu && !side && <div className="ec-popup" data-grid={menu==='Candle interval'} role="group" aria-label={menu+' options'}>
            <strong>{menu==='Chart style'?'Chart type':menu}</strong>
            {(menu==='Candle interval'?intervals:['Line','Area','Candlestick'] as Style[]).map(value=>{
              const selected=value===interval || value===style
              return <button key={value} aria-pressed={selected} onClick={()=>{
                if(typeof value==='number')setInterval(value);else setStyle(value)
                toolbar.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus()
                setMenu(null)
              }}>{typeof value==='number'?intervalLabel(value):value}{selected&&<Check size={16}/>}</button>
            })}
          </div>}
        </div>
        {mobileHistory && <aside ref={sheet} className="ec-history-sheet" aria-label="Recent trade history"
          aria-hidden={overlay!=='history'} inert={overlay!=='history'}>
          <button className="ec-history-close" aria-label="Close recent trades" onClick={()=>{setOverlay(null);historyToggle.current?.focus()}}><X size={17}/></button>
          {overlay==='history' && mobileHistory}
        </aside>}
      </div>
    </section>
  )
}
const pair: Instrument = {
  id: 'EURUSD-OTC',
  name: 'EUR / USD',
  enabled: true,
  payoutBps: 8000,
  source: 'synthetic_otc',
  modelVersion: 'demo'
}
const noop = () => {}
export function ChartDemo() {
  const [light, theme] = useState(false),
    [trades, setTrades] = useState<Prediction[]>([])
  const quote = useRef(109000),
    timer = useRef(0)
  const capture = useRef((_: string, p: number) => {
    quote.current = p
  }).current
  useEffect(() => () => clearTimeout(timer.current), [])
  function open() {
    const now = Date.now(),
      entry = quote.current
    const trade: Prediction = {
      accountType: "demo",
      id: now,
      instrument: pair.id,
      direction: 'UP',
      stake: 1000,
      payoutBps: 8000,
      duration: 5,
      entry,
      entrySecond: Math.floor(now / 1000),
      expiresAt: new Date(now + 5000).toISOString(),
      outcome: 'OPEN',
      exit: null,
      exitSecond: null,
      credit: 0
    }
    setTrades([trade])
    timer.current = window.setTimeout(() => {
      const win = quote.current > entry
      setTrades([
        {
          ...trade,
          outcome: win ? 'WIN' : 'LOSS',
          exit: quote.current,
          exitSecond: Math.floor(Date.now() / 1000),
          credit: win ? 1800 : 0
        }
      ])
    }, 5000)
  }
  return (
    <main className="ec-demo">
      <header>
        <h1>Chart demo</h1>
        <button onClick={() => theme(!light)}>Switch theme</button>
        <button disabled={trades[0]?.outcome === 'OPEN'} onClick={open}>
          Open 5s demo trade
        </button>
      </header>
      <MarketChart
        demo
        light={light}
        pinOwner="demo"
        instrument={pair}
        markets={[pair]}
        predictions={trades}
        onMarketChange={noop}
        onClock={noop}
        onStatus={noop}
        onQuote={capture}
      />
    </main>
  )
}
