import { useEffect, useRef, useState } from 'react'
import { Maximize, ChartCandlestick, Activity, Pencil, History as HistoryIcon } from 'lucide-react'
import {
  api,
  price,
  pricePrecision,
  socket,
  type Instrument,
  type Prediction,
  type Candle,
  type MarketTick
} from './api'
import { MarketPicker } from './MarketPicker'
import { canvas } from './chartCanvas'
import { ChartData, overlays, type Bar, type Tick, type Indicator, type Style } from './chartData'
import './chart.css'

type Props = {
  pinOwner: string
  instrument: Instrument
  markets: Instrument[]
  predictions: Prediction[]
  onMarketChange: (id: string) => void
  onClock: (offset: number) => void
  onStatus: (live: boolean) => void
  onQuote: (id: string, price: number) => void
  demo?: boolean
  light?: boolean
  feedUrl?: string
}
function fromServer(c: Candle, v: number): Bar {
  return { t: c.time * 1000, o: c.open / 1e5, c: c.close / 1e5, l: c.low / 1e5, h: c.high / 1e5, v }
}
type History = { sequence: number; candles: Candle[] }
export function MarketChart({
  pinOwner,
  instrument,
  markets,
  predictions,
  onMarketChange,
  onClock,
  onStatus,
  onQuote,
  demo,
  light,
  feedUrl
}: Props) {
  const host = useRef<HTMLDivElement>(null),
    frame = useRef<HTMLElement>(null)
  const engine = useRef<ReturnType<typeof canvas> | null>(null)
  const [interval, setInterval] = useState(5),
    [style, setStyle] = useState<Style>('Candlestick')
  const [indicators, setIndicators] = useState<Indicator[]>([]),
    [tool, setTool] = useState('pan')
  const [status, setStatus] = useState('Connecting'),
    [last, setLast] = useState<number>(),
    [rising, setRising] = useState(true)
  const [back, setBack] = useState(false),
    [notice, setNotice] = useState('')
  const history = useRef<() => void>(() => {})
  const active = useRef(new Set<number>())
  useEffect(() => {
    if (!host.current) return
    const data = new ChartData(interval),
      plot = canvas(host.current, data, pricePrecision(instrument.id), setBack, (p) =>
        setNotice('Price alarm · ' + p.toFixed(pricePrecision(instrument.id)))
      )
    engine.current = plot
    setStatus('Connecting')
    setLast(undefined)
    setNotice('')
    setBack(false)
    active.current.clear()
    const abort = new AbortController()
    let seq = 0,
      retry = 0,
      ws: WebSocket | undefined,
      demoTimer = 0,
      watchdog = 0
    const url = '/instruments/' + instrument.id + '/candles?rate=10&interval=' + interval
    function apply(tick: Tick) {
      if (tick.seq <= seq) return
      seq = tick.seq
      data.tick(tick)
      plot.update(tick.price, tick.ts)
      setLast(tick.price * 1e5)
      setRising(tick.price >= (data.bars.at(-1)?.o ?? tick.price))
      onClock(tick.ts - Date.now())
      onQuote(instrument.id, tick.price * 1e5)
      onStatus(true)
      setStatus('Live')
    }
    let fetching = false
    history.current = async () => {
      if (fetching || !data.bars.length || data.bars.length >= 3000) return
      fetching = true
      try {
        const before = data.bars[0].t / 1000
        const h = await api<History>(url.replace('?', '?before=' + before + '&'), { signal: abort.signal })
        const retained = data.bars.slice()
        data.bars = []
        data.stats = []
        data.columns = {}
        h.candles.forEach((c) => data.put(fromServer(c, interval * 10)))
        retained.forEach((b) => data.put(b))
        plot.update(data.bars.at(-1)!.c)
      } catch {
        if (!abort.signal.aborted) setNotice('Could not load earlier candles.')
      } finally {
        fetching = false
      }
    }
    function connect() {
      const resume = seq > 0 && (feedUrl || Date.now() / 100 - seq < 4900)
      const current = feedUrl
        ? new WebSocket(feedUrl)
        : socket(
            '/ws/market/' + instrument.id + '?rate=10&interval=' + interval + (resume ? '&after=' + seq : '')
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
            setLast(msg.c * 1e5)
            setRising(msg.c >= msg.o)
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
                  price: m.price / 1e5,
                  candle: fromServer(m.candle, m.sequence - m.candle.time * 10 + 1)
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
            data.put(fromServer(c, Math.min(interval * 10, h.sequence - c.time * 10 + 1)))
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
          onStatus(false)
          setStatus('Reconnecting')
          retry = window.setTimeout(connect, 1000)
        }
      }
    }
    if (demo) {
      const step = interval * 10
      const now = Math.floor(Date.now() / 100)
      // Every timeframe samples the same path, including when a demo trade is open.
      const quoteAt = (n: number) =>
        1.09 + 0.002 * Math.sin(n / 370) + 0.0007 * Math.sin(n / 83) + 0.00015 * Math.cos(n / 17)
      for (let first = Math.floor(now / step) * step - 299 * step; first <= now; first += step) {
        const end = Math.min(first + step - 1, now)
        const bar = {
          t: first * 100,
          o: quoteAt(first),
          h: -Infinity,
          l: Infinity,
          c: quoteAt(end),
          v: end - first + 1
        }
        for (let n = first; n <= end; n++) {
          const p = quoteAt(n)
          bar.h = Math.max(bar.h, p)
          bar.l = Math.min(bar.l, p)
        }
        data.put(bar)
      }
      seq = now
      demoTimer = window.setInterval(() => {
        const end = Math.floor(Date.now() / 100)
        for (let n = Math.max(seq + 1, end - step); n <= end; n++)
          apply({ seq: n, price: quoteAt(n), ts: n * 100 })
      }, 100)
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
  }, [instrument.id, interval, onClock, onQuote, onStatus, demo, light, feedUrl])
  useEffect(
    () => engine.current?.settings(style, indicators),
    [style, indicators, interval, instrument.id, light]
  )
  useEffect(() => engine.current?.tool(tool), [tool, interval, instrument.id, light])
  useEffect(() => {
    const current = predictions.filter((p) => p.instrument === instrument.id)
    engine.current?.trades(current)
    current
      .filter((t) => t.outcome !== 'OPEN' && active.current.has(t.id))
      .forEach((t) => engine.current?.result(t))
    active.current = new Set(current.filter((t) => t.outcome === 'OPEN').map((t) => t.id))
  }, [predictions, instrument.id, interval, light])
  return (
    <section
      className="chart-panel panel ec-panel"
      ref={frame}
      data-light={light}
      aria-label="Market price chart"
    >
      <div className="chart-top">
        <div className="chart-quote">
          <div className="chart-symbol">
            <MarketPicker
              key={pinOwner}
              owner={pinOwner}
              instrument={instrument}
              markets={markets}
              choose={onMarketChange}
            />
            {instrument.source === 'synthetic_otc' && <span className="tag">Synthetic OTC</span>}
            <span className="payout-badge" title="Payout rate">
              {instrument.payoutBps / 100}%
            </span>
          </div>
          <div className={rising ? 'market-price positive' : 'market-price negative'}>
            {last === undefined ? '—' : price(last, instrument.id)}
          </div>
        </div>
        <div className="chart-tools">
          <span className={status === 'Live' ? 'connection live' : 'connection'}>
            <i />
            {status}
          </span>
          <button
            className="icon-button"
            type="button"
            title="Toggle fullscreen"
            aria-label="Toggle chart fullscreen"
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
              else void frame.current?.requestFullscreen().catch(() => {})
            }}
          >
            <Maximize size={17} />
          </button>
        </div>
      </div>
      <div className="ec-stage">
        <div className="chart-canvas" ref={host} />
        {back && (
          <button className="go-live" onClick={() => engine.current?.live()}>
            Go to live
          </button>
        )}
        {notice && (
          <button className="ec-notice" role="status" onClick={() => setNotice('')}>
            {notice} ×
          </button>
        )}
        <div className="ec-controls" role="group" aria-label="Chart controls">
          <label className="ec-control" title="Candle interval">
            {interval < 60 ? interval + 's' : interval / 60 + 'm'}
            <select aria-label="Candle interval" value={interval} onChange={e => setInterval(+e.target.value)}>
              {[5, 15, 30, 60, 300].map(v => <option key={v} value={v}>{v < 60 ? v + 's' : v / 60 + 'm'}</option>)}
            </select>
          </label>
          <label className="ec-control" title={'Chart style · ' + style}>
            <ChartCandlestick size={17}/>
            <select aria-label="Chart style" value={style.toLowerCase()} onChange={e => setStyle(e.target.selectedOptions[0].text as Style)}>
              {['Line', 'Area', 'Candlestick'].map(v => <option key={v} value={v.toLowerCase()}>{v}</option>)}
            </select>
          </label>
          <details onBlur={e => {if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false}}
            onKeyDown={e => {if (e.key === 'Escape') {e.currentTarget.open = false; e.currentTarget.querySelector('summary')?.focus()}}}>
            <summary className="ec-control" title="Indicators" aria-label="Indicators"><Activity size={17}/></summary>
            <div>{overlays.map(i => <label key={i}><input type="checkbox" checked={indicators.includes(i)}
              onChange={() => setIndicators(prev => prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i])}/>{i}</label>)}</div>
          </details>
          <label className="ec-control" title={'Edit chart · ' + tool} data-active={tool !== 'pan'}>
            <Pencil size={16}/>
            <select aria-label="Chart tool" value={tool} onChange={e => {
              if (e.target.value === 'clear') engine.current?.clear()
              else setTool(e.target.value)
            }}>
              <option value="pan">Pan</option><option value="trend">Draw trend line · two taps</option>
              <option value="alarm">Add price alarm</option><option value="clear">Clear alarms</option>
            </select>
          </label>
        </div>
        {!demo && !feedUrl && <button className="ec-earlier" title="Load earlier" aria-label="Load earlier" onClick={() => history.current()}><HistoryIcon size={16}/></button>}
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
