import { useEffect, useRef, useState } from 'react'
import { AreaSeries, BarSeries, CandlestickSeries, LineSeries, createSeriesMarkers, type SeriesMarker, ColorType, createChart, CrosshairMode, LineStyle, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts'
import { Maximize, RefreshCw } from 'lucide-react'
import { api, units, price, pricePrecision, socket, type Candle, type MarketTick, type Instrument, type Prediction } from './api'

import { MarketPicker } from './MarketPicker'

type ChartStyle = 'candle' | 'line' | 'area' | 'bar'

type History = { candles: Candle[]; sequence: number }
type ChartResult = { trade: Prediction; hideAt: number }
const resultDisplayMs = 4000

function resultLabel(trade: Prediction) {
  const net = trade.credit - trade.stake
  return net === 0 ? 'Refund' : (net > 0 ? '+' : '') + units(net)
}

const plot = (item: Candle) => ({
  time: item.time as UTCTimestamp,
  open: item.open / 100000,
  high: item.high / 100000,
  low: item.low / 100000,
  close: item.close / 100000,
})

export function MarketChart({ pinOwner, instrument, markets, predictions, onMarketChange, onStatus, onClock, onQuote }: {
  pinOwner: string
  predictions: Prediction[]
  instrument: Instrument
  markets: Instrument[]
  onMarketChange: (id: string) => void
  onStatus: (live: boolean) => void
  onQuote: (id: string, value: number) => void
  onClock: (offset: number) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const seriesRef = useRef<{ candle: ISeriesApi<'Candlestick'>; line: ISeriesApi<'Line'>; area: ISeriesApi<'Area'>; bar: ISeriesApi<'Bar'> } | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const older = useRef<() => Promise<void>>(async () => {})
  const [interval, setInterval] = useState(5)
  const [view, setView] = useState<ChartStyle>('candle')
  const [last, setLast] = useState<number>()
  const [open, setOpen] = useState<number>()
  const [status, setStatus] = useState('Connecting')
  const [loading, setLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const openTradeIds = useRef(new Set<number>())
  const [results, setResults] = useState<ChartResult[]>([])

  useEffect(() => {
    const marketTrades = predictions.filter(trade => trade.instrument === instrument.id)
    const settledTrades = marketTrades.filter(trade => trade.outcome !== 'OPEN' && openTradeIds.current.has(trade.id))
    openTradeIds.current = new Set(marketTrades.filter(trade => trade.outcome === 'OPEN').map(trade => trade.id))
    if (!marketTrades.length) {
      setResults(current => current.length ? [] : current)
    } else if (settledTrades.length) {
      const hideAt = Date.now() + resultDisplayMs
      setResults(current => [...current, ...settledTrades.map(trade => ({ trade, hideAt }))])
    }
  }, [instrument.id, predictions])

  useEffect(() => {
    if (!results.length) return
    const nextExpiry = Math.min(...results.map(result => result.hideAt))
    const timer = window.setTimeout(() => {
      setResults(current => current.filter(result => result.hideAt > Date.now()))
    }, Math.max(1, nextExpiry - Date.now()))
    return () => window.clearTimeout(timer)
  }, [results])

  useEffect(() => {
    if (!host.current) return
    setStatus('Connecting')
    setLast(undefined)
    setOpen(undefined)
    setLoading(false)
    setHistoryError('')
    const chart = createChart(host.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#141414' }, textColor: 'rgba(229,255,255,0.56)', fontFamily: 'Roboto, Arial, sans-serif', fontSize: 12, attributionLogo: true },
      grid: { vertLines: { color: 'rgba(255,255,255,0.05)' }, horzLines: { color: 'rgba(255,255,255,0.05)' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: 'rgba(255,255,255,0.08)' },
      timeScale: { timeVisible: true, secondsVisible: true, borderColor: 'rgba(255,255,255,0.08)', rightOffset: 4 },
    })
    const precision = pricePrecision(instrument.id)
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#28bd66', downColor: '#ff5765', borderVisible: false, wickUpColor: '#28bd66', wickDownColor: '#ff5765',
      priceFormat: { type: 'price', precision, minMove: 10 ** -precision },
    })
    const line = chart.addSeries(LineSeries, {
      color: '#66ffe5', lineWidth: 2, visible: false,
      priceFormat: { type: 'price', precision, minMove: 10 ** -precision },
    })
    const priceFormat = { type: 'price' as const, precision, minMove: 10 ** -precision }
    const area = chart.addSeries(AreaSeries, { priceFormat, visible: false, lineColor: '#66ccff', topColor: '#66ccff55', bottomColor: '#66ccff05' })
    const bar = chart.addSeries(BarSeries, { priceFormat, visible: false, upColor: '#28bd66', downColor: '#ff5765' })
    seriesRef.current = { candle: series, line, area, bar }
    const linePoint = (item: Candle) => ({ time: item.time as UTCTimestamp, value: item.close / 100000 })
    const setData = (items: Candle[]) => {
      const bars = items.map(plot)
      const closes = items.map(linePoint)
      completed.length = 0
      series.setData(bars)
      bar.setData(bars)
      line.setData(closes)
      area.setData(closes)
    }
    const path = '/instruments/' + instrument.id + '/candles'
    const intervalQuery = '?rate=10&interval=' + interval
    const historyQuery = (first?: number) => first ? '?before=' + first + '&rate=10&interval=' + interval : intervalQuery
    const controller = new AbortController()
    let candles: Candle[] = []
    let ws: WebSocket | undefined
    let retry = 0
    let watchdog = 0
    let lastSequence = 0
    let receivedLiveTick = false
    let loaded = false
    let delay = 1000

    const timeScale = chart.timeScale()
    const centerLiveCandle = () => {
      const visibleBars = timeScale.width() / timeScale.options().barSpacing
      if (visibleBars > 0) {
        timeScale.scrollToPosition(visibleBars * 0.4, !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      }
    }

    let displayed = 0, displayFrom = 0, candleTime = 0, animationStart = 0, frameId = 0
    const completed: Candle[] = []
    function draw(c: Candle) {
      series.update(plot(c)); bar.update(plot(c)); line.update(linePoint(c)); area.update(linePoint(c))
    }
    function animate(now: number) {
      for (const closed of completed.splice(0)) draw(closed)
      const c = candles.at(-1)
      if (loaded && c && c.time === candleTime) {
        const t = Math.min(1, (now-animationStart)/100)
        displayed = displayFrom + (c.close-displayFrom)*t*(2-t)
        draw({...c, close: displayed, high: Math.max(c.high, displayed), low: Math.min(c.low, displayed)})
        if(timeScale.scrollPosition() >= 0) {
          const fraction = Math.min(1,(lastSequence/10-c.time+Math.max(0,now-animationStart)/1000)/interval)
          timeScale.scrollToPosition(timeScale.width()/timeScale.options().barSpacing*.4+fraction,false)
        }
      }
      frameId=requestAnimationFrame(animate)
    }
    frameId=requestAnimationFrame(animate)
    const apply = (tick: MarketTick) => {
      if (tick.sequence < lastSequence || (receivedLiveTick && tick.sequence === lastSequence)) return
      if (lastSequence && tick.sequence > lastSequence + 1) {
        lastSequence = 0
        ws?.close()
        return
      }
      lastSequence = tick.sequence
      receivedLiveTick = true
      const tail = candles.at(-1)
      if (tail?.time === tick.candle.time) candles[candles.length - 1] = tick.candle
      else candles.push(tick.candle)
      if (candles.length > 960) {
        candles = candles.slice(-840)
        setData(candles)
      }
      if (tail && tail.time !== tick.candle.time) completed.push(tail)
      displayFrom = candleTime === tick.candle.time ? displayed : tick.candle.open
      candleTime = tick.candle.time
      animationStart = performance.now()
      setOpen(tick.candle.open)
      setLast(tick.price)
      onQuote(instrument.id, tick.price)
      onClock(tick.serverTime - Date.now())
      onStatus(true)
      setStatus('Live')
      window.clearTimeout(watchdog)
      watchdog = window.setTimeout(() => ws?.close(), 5000)
    }

    const connect = () => {
      const resume = lastSequence > 0 && performance.now() - animationStart < 490000
      loaded = resume
      if (!resume) lastSequence = 0
      receivedLiveTick = false
      const queued: MarketTick[] = []
      ws = socket('/ws/market/' + instrument.id + intervalQuery + (resume ? "&after="+lastSequence : ""))
      const current = ws
      watchdog = window.setTimeout(() => current.close(), 5000)
      current.onmessage = (event) => {
        const tick = JSON.parse(event.data) as MarketTick
        if (loaded) apply(tick)
        else queued.push(tick)
      }
      current.onopen = async () => {
        if (resume) return
        try {
          const history = await api<History>(path + historyQuery(), { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) })
          const data = history.candles
          if (controller.signal.aborted || current.readyState !== WebSocket.OPEN || !data.length) return
          const first = data[0].time
          const earlier = candles.filter(item => item.time < first)
          const contiguous = earlier.at(-1)?.time === first - interval
          candles = [...(contiguous ? earlier : []), ...data].slice(-960)
          setData(candles)
          if (!earlier.length && !contiguous && timeScale.scrollPosition() >= 0) centerLiveCandle()
          lastSequence = history.sequence
          loaded = true
          delay = 1000
          for (const tick of queued) {
            apply(tick)
            if (current.readyState !== WebSocket.OPEN) break
          }
        } catch {
          current.close()
        }
      }
      current.onclose = () => {
        window.clearTimeout(watchdog)
        if (controller.signal.aborted) return
        loaded = false
        onStatus(false)
        setStatus('Reconnecting')
        retry = window.setTimeout(connect, delay + Math.random() * 300)
        delay = Math.min(10000, delay * 2)
      }
    }
    connect()

    older.current = async () => {
      const first = candles[0]?.time
      if (!loaded || !first) return
      setLoading(true)
      setHistoryError('')
      try {
        const history = await api<History>(path + historyQuery(first), {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        })
        const data = history.candles
        if (controller.signal.aborted || candles[0]?.time !== first) return
        const view = chart.timeScale().getVisibleLogicalRange()
        candles = [...data, ...candles]
        setData(candles)
        if (view) chart.timeScale().setVisibleLogicalRange({ from: view.from + data.length, to: view.to + data.length })
      } catch {
        if (!controller.signal.aborted) setHistoryError('Could not load older candles.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    return () => {
      cancelAnimationFrame(frameId)
      controller.abort()
      window.clearTimeout(retry)
      window.clearTimeout(watchdog)
      ws?.close()
      seriesRef.current = null
      chart.remove()
      onStatus(false)
    }
  }, [instrument.id, interval, onClock, onStatus, onQuote])

  useEffect(() => {
    const collection = seriesRef.current
    if (!collection) return
    for (const [key, value] of Object.entries(collection)) value.applyOptions({ visible: key === view })
    const series = collection[view]
    const bucket = (second: number) => (Math.floor(second / interval) * interval) as UTCTimestamp
    const points: SeriesMarker<UTCTimestamp>[] = []
    const openTrades = predictions.filter(item => item.instrument === instrument.id && item.outcome === 'OPEN')
    for (const trade of openTrades.slice(0, 20)) {
      const buy = trade.direction === 'UP'
      points.push({
        time: bucket(trade.entrySecond), price: trade.entry / 100000, position: buy ? 'atPriceBottom' : 'atPriceTop',
        color: buy ? '#38d67b' : '#ff5765', shape: buy ? 'arrowUp' : 'arrowDown',
        text: (buy ? 'Up ' : 'Down ') + units(trade.stake),
      })
    }
    for (const { trade } of results) {
      if (trade.instrument !== instrument.id || trade.exit === null || trade.exitSecond === null) continue
      const net = trade.credit - trade.stake
      points.push({
        time: bucket(trade.exitSecond), price: trade.exit / 100000, position: 'atPriceMiddle',
        color: net > 0 ? '#38d67b' : net < 0 ? '#ff5765' : '#c3cbd1', shape: 'circle',
        text: resultLabel(trade),
      })
    }
    const markers = createSeriesMarkers(series, points.sort((a, b) => a.time - b.time))
    const lines = openTrades      .slice(0, 5).map(item => series.createPriceLine({
        price: item.entry / 100000,
        color: item.direction === 'UP' ? '#28bd66' : '#ff5765',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'Entry #' + item.id,
      }))
    return () => {
      if (seriesRef.current === collection) {
        markers.detach()
        lines.forEach(line => series.removePriceLine(line))
      }
    }
  }, [instrument.id, interval, predictions, results, view])

  const rising = last === undefined || open === undefined || last >= open
  return (
    <section className="chart-panel panel" ref={frame} aria-label="Market price chart">
      <div className="chart-top">
        <div className="chart-quote">
          <div className="chart-symbol">
            <MarketPicker key={pinOwner} owner={pinOwner} instrument={instrument} markets={markets} choose={onMarketChange}/>
            {instrument.source === 'synthetic_otc' && <span className="tag">Synthetic OTC</span>}
            <span className="payout-badge" title="Payout rate">{instrument.payoutBps / 100}%</span>
          </div>
          <div className={rising ? 'market-price positive' : 'market-price negative'}>
            {last === undefined ? '—' : price(last, instrument.id)}
          </div>
        </div>
        <div className="chart-tools">
          <span className={status === 'Live' ? 'connection live' : 'connection'}><i />{status}</span>
          <button className="icon-button" type="button" title="Toggle fullscreen" aria-label="Toggle chart fullscreen" onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
            else void frame.current?.requestFullscreen().catch(() => {})
          }}><Maximize size={17} /></button>
        </div>
      </div>
      <div className="chart-canvas" ref={host} />
      <div className="sr-only" role="status">
        {results.filter(({ trade }) => trade.instrument === instrument.id).map(({ trade }) => <span key={trade.id}>Trade #{trade.id} result {resultLabel(trade)}</span>)}
      </div>
      <div className="chart-foot">
        <div className="chart-options">
          <label><span className="sr-only">Candle interval</span>
            <select aria-label="Candle interval" value={interval} onChange={event => {
              onStatus(false)
              setInterval(Number(event.target.value))
            }}>
              {[1, 5, 15, 30, 60, 300].map(value => <option key={value} value={value}>{value < 60 ? value + 's' : value / 60 + 'm'}</option>)}
            </select>
          </label>
          <label><span className="sr-only">Chart style</span>
            <select aria-label="Chart style" value={view} onChange={event => setView(event.target.value as ChartStyle)}>
              <option value="candle">Candles</option><option value="line">Line</option><option value="area">Area</option><option value="bar">OHLC bars</option>
            </select>
          </label>
          <span>UTC</span>
        </div>
        {historyError && <span role="status">{historyError}</span>}
        <button className="text-button" disabled={loading || status !== 'Live'} onClick={() => void older.current()}>
          <RefreshCw size={13} /> {loading ? 'Loading…' : 'Load earlier'}
        </button>
      </div>
    </section>
  )
}
