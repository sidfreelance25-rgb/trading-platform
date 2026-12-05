import { specs, defaults, study, type Preferences } from './indicators'
import { graphic, init, use } from 'echarts/core'
import { CandlestickChart, LineChart, BarChart, CustomChart, ScatterChart } from 'echarts/charts'
import {
  GridComponent,
  DataZoomComponent,
  TooltipComponent,
  AxisPointerComponent,
  MarkLineComponent,
  MarkPointComponent,
  GraphicComponent
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { tickMs, ChartData, type Point, type Style } from './chartData'
import type { Prediction } from './api'
use([
  CandlestickChart,
  LineChart,
  BarChart,
  CustomChart,
  ScatterChart,
  GridComponent,
  DataZoomComponent,
  TooltipComponent,
  AxisPointerComponent,
  MarkLineComponent,
  MarkPointComponent,
  GraphicComponent,
  CanvasRenderer
])
export function canvas(
  host: HTMLDivElement,
  data: ChartData,
  precision: number,
  onHistory: (v: boolean) => void,
  onAlarm: (p: number) => void,
  loadEarlier: () => void,
  alertKey?: string
) {
  const chart = init(host, undefined, { renderer: 'canvas', devicePixelRatio: Math.max(1, window.devicePixelRatio || 1) })
  const css = getComputedStyle(host)
  const color = (name: string) => css.getPropertyValue('--plot-' + name).trim()
  const up = color('up'),
    down = color('down'),
    ink = color('ink'),
    gridColor = color('grid')
  const viewport = window.matchMedia('(max-width: 700px)')
  let mobile = viewport.matches
  let plotLeft = mobile ? -4 : 12, plotRight = mobile ? 0 : 66
  const localTime = new Intl.DateTimeFormat(undefined, data.seconds >= 86400
    ? { day: 'numeric', month: 'short' }
    : data.seconds >= 3600
      ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
      : data.seconds >= 60
        ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
        : { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  let previewDuration: number | undefined
  let previewExpiry: number | undefined
  let fitPreview = false
  let previewBaseSpan: number | undefined
  let lastTickTime: number | undefined
  const priceGuide = document.createElement('div')
  const priceTag = document.createElement('span')
  priceGuide.className = 'live-price-guide'
  priceGuide.hidden = true
  const candleTimer = document.createElement('time')
  candleTimer.className = 'candle-countdown'
  candleTimer.setAttribute('aria-label', 'Time remaining in candle')
  priceGuide.append(priceTag, candleTimer)
  host.append(priceGuide)
  priceGuide.style.left = plotLeft + 'px'
  priceGuide.style.right = plotRight + 'px'
  // Only the forming candle needs animation. Keep confirmed OHLC in ChartData
  // and project a small overlay without rebuilding the historical series per frame.
  const wick = new graphic.Rect({ silent: true, ignore: true, zlevel: 1 })
  const body = new graphic.Rect({ silent: true, ignore: true, zlevel: 1, z: 1 })
  chart.getZr().add(wick)
  chart.getZr().add(body)
  function paintRect(rect: typeof body, x: number, y: number, width: number, height: number, fill: string) {
    const shape = rect.shape
    if (rect.ignore || shape.x !== x || shape.y !== y || shape.width !== width ||
        shape.height !== height || rect.style.fill !== fill) {
      rect.attr({ ignore: false, shape: { x, y, width, height }, style: { fill } })
    }
  }
  let glide: { from:number; to:number; start:number } | undefined
  let displayed: number | undefined
  let liveBarTime: number | undefined
  let lastArrival = -Infinity
  let motionFrame = 0
  let hasAxes = false
  function resetMotion() {
    cancelAnimationFrame(motionFrame)
    motionFrame = 0
    glide = undefined
    displayed = undefined
    liveBarTime = undefined
    lastArrival = -Infinity
  }
  function paintLive(now: number) {
    const bar = data.bars.at(-1)
    if (!bar || !hasAxes || chart.isDisposed()) return
    const overlay = mobile && style === 'Candlestick'
    let close = bar.c
    if (overlay && glide && liveBarTime === bar.t && !document.hidden && !reducedMotion.matches) {
      const progress = Math.max(0, Math.min(1, (now - glide.start) / (tickMs * 0.75)))
      close = glide.from + (glide.to - glide.from) * progress
      if (progress === 1) glide = undefined
    }
    displayed = close
    const [x, y] = chart.convertToPixel({gridIndex: 0}, [bar.t, close]) as Point
    const showCandle = overlay && chart.containPixel({gridIndex: 0}, [x, y])
    if (showCandle) {
      const axis = {yAxisIndex: 0}
      const open = chart.convertToPixel(axis, bar.o) as number
      const high = chart.convertToPixel(axis, bar.h) as number
      const low = chart.convertToPixel(axis, bar.l) as number
      const color = close >= bar.o ? up : down
      const width = candleWidth()
      paintRect(wick, x - 0.5, high, 1, Math.max(1, low - high), color)
      paintRect(body, x - width / 2, Math.min(open, y), width, Math.max(1, Math.abs(open - y)), color)
    } else if (!body.ignore) {
      wick.attr({ ignore: true })
      body.attr({ ignore: true })
    }
    const hidden = !Number.isFinite(y) || !chart.containPixel({ gridIndex: 0 }, [Math.max(1, plotLeft + 1), y])
    if (priceGuide.hidden !== hidden) priceGuide.hidden = hidden
    if (!hidden) {
      const top = (mobile ? Math.round(y) : y) + 'px'
      if (priceGuide.style.top !== top) priceGuide.style.top = top
      const label = close.toFixed(precision)
      if (priceTag.textContent !== label) priceTag.textContent = label
      if (mobile) {
        updateCandleTimer()
        const candleX = x
        const available = priceGuide.clientWidth - priceTag.offsetWidth
        const half = candleTimer.offsetWidth / 2 + 2
        candleTimer.style.left = Math.max(half, Math.min(available - half, (candleX - plotLeft + available) / 2)) + 'px'
      }
    }
    if (glide && showCandle && !motionFrame && !document.hidden && !reducedMotion.matches) {
      motionFrame = requestAnimationFrame(time => { motionFrame = 0; paintLive(time) })
    }
  }
  chart.on('rendered', () => paintLive(performance.now()))
  let style: Style = 'Candlestick',
    indicators: string[] = [],
    structural = true,
    dirty = true
  let trades: Prediction[] = [],
    alarms: number[] = [],
    tool = 'pan',
    pending: Point | undefined
  if (alertKey) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(alertKey) ?? '[]')
      if (Array.isArray(saved)) alarms = saved.filter(Number.isFinite)
    } catch { /* Storage is optional. */ }
  }
  function saveAlerts() {
    if (alertKey) {
      try { sessionStorage.setItem(alertKey, JSON.stringify(alarms)) } catch { /* Keep alerts in memory. */ }
    }
  }
  const trends: Point[][] = []
  let keys: string[] = [],
    follow = true,
    span = data.seconds * 1000 * (mobile ? 30 : 92),
    previous: number | undefined
  let clockOffset = 0
  function updateCandleTimer() {
    const bar = data.bars.at(-1)
    if (!mobile || !bar) return
    const seconds = Math.max(0, Math.min(data.seconds, Math.ceil((bar.t + data.seconds * 1000 - Date.now() - clockOffset) / 1000)))
    const text = [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':')
    if (candleTimer.textContent !== text) candleTimer.textContent = text
  }
  const candleClock = window.setInterval(updateCandleTimer, 200)
  const resultQueue: Prediction[] = []
  let resultTimeout = 0
  let resultCard: HTMLDivElement | undefined
  function showNextResult() {
    resultCard?.remove()
    resultTimeout = 0
    const trade = resultQueue.shift()
    if (!trade || trade.exit === null) return
    const net = (trade.credit - trade.stake) / 100
    const [x,y] = chart.convertToPixel({gridIndex: 0}, [Date.parse(trade.outcome==='SOLD' && trade.settledAt ? trade.settledAt : trade.expiresAt), trade.exit / 100000]) as Point
    resultCard = document.createElement('div')
    resultCard.className = 'mobile-trade-result'
    resultCard.dataset.outcome = trade.outcome
    resultCard.setAttribute('role', 'status')
    resultCard.setAttribute('aria-label', 'Trade #' + trade.id + ' result')
    const amount = document.createElement('strong')
    amount.textContent = (net > 0 ? '+' : '') + net.toFixed(2)
    resultCard.append('Result (P/L)', amount)
    host.append(resultCard)
    resultCard.style.left = Math.max(4, Math.min(x - resultCard.offsetWidth - 6, host.clientWidth - resultCard.offsetWidth - 4)) + 'px'
    resultCard.style.top = Math.max(4, Math.min(y - resultCard.offsetHeight / 2, host.clientHeight - resultCard.offsetHeight - 4)) + 'px'
    resultTimeout = window.setTimeout(showNextResult, 2500)
  }
  let countdown = 0
  let audio: AudioContext | undefined
  const drawn = new Map<string, string>()
  let liveEnd: number | undefined
  let first: number | undefined, last: number | undefined
  const duration = data.seconds * 1000
  // Right-side room kept after the chart steps, and the room left that triggers the next step.
  const restRoom = 0.65, minRoom = 0.06
  const horizontalSlideMs = 650, priceSlideMs = 520
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let slide: { from: number; to: number; t0: number } | undefined
  let pressed = false, zoomed = false, pushedSpan = 0
  // ECharts owns the window while the user drags or pinches; pushing our copy back would snap it to a stale value.
  let touched = -Infinity, settle = 0
  let fling = 0
  const samples: { t: number; centre: number; width: number }[] = []
  let offscreen: boolean | undefined
  let frame = 0, lastFlush = 0
  function invalidate() {
    dirty = true
    if (!frame) frame = requestAnimationFrame(tick)
  }
  function publish(from: number | undefined, to: number | undefined) {
    if (from === undefined || to === undefined) return
    const view = Math.round(from) + ',' + Math.round(to)
    if (host.dataset.view !== view) host.dataset.view = view
  }
  function reportOffscreen(from: number | undefined, to: number | undefined) {
    const bar = data.bars.at(-1)
    const away = mobile
      ? from !== undefined && to !== undefined && !!bar && (bar.t < from || bar.t > to)
      : !follow
    if (away === offscreen) return
    offscreen = away
    onHistory(away)
  }
  chart.on('datazoom', () => {
    previewBaseSpan = undefined
    const zoom = (chart.getOption().dataZoom as { startValue: number; endValue: number }[])[0]
    first = zoom.startValue
    last = zoom.endValue
    if (pushedSpan && Math.abs(last - first - pushedSpan) > pushedSpan * 0.002) zoomed = true
    span = Math.max(data.seconds * 3000, last - first)
    follow = last >= (data.bars.at(-1)?.t ?? 0)
    liveEnd = last
    priceView = priceTarget = undefined
    slide = undefined
    reportOffscreen(first, last)
    publish(first, last)
    if (!follow && first <= data.bars[0].t + data.seconds * 3000) loadEarlier()
    touched = performance.now()
    if (pressed) {
      samples.push({ t: touched, centre: (first + last) / 2, width: last - first })
      if (samples.length > 12) samples.shift()
    }
    window.clearTimeout(settle)
    settle = window.setTimeout(invalidate, 220)
    if (trends.length) invalidate()
  })
  function stopFling() {
    cancelAnimationFrame(fling)
    fling = 0
  }
  // Carry a finger flick on as a decaying glide so a drag does not stop dead on release.
  function startFling() {
    const now = performance.now()
    const recent = samples.filter((sample) => now - sample.t < 90)
    samples.length = 0
    if (!mobile || reducedMotion.matches || recent.length < 3 || first === undefined || last === undefined) return
    const a = recent[0], b = recent[recent.length - 1]
    if (b.t <= a.t || Math.abs(b.width - a.width) > a.width * 0.004) return
    const unit = (last - first) / plotWidth()
    let velocity = (b.centre - a.centre) / (b.t - a.t)
    if (Math.abs(velocity) / unit < 0.15) return
    let from = first, to = last, previous = now
    const lowest = Math.min(data.bars[0].t, first), highest = data.bars.at(-1)!.t + (last - first) * (restRoom + minRoom)
    const step = (time: number) => {
      const dt = Math.min(48, time - previous)
      previous = time
      velocity *= Math.exp(-dt / 325)
      let shift = velocity * dt
      if (from + shift < lowest) { shift = lowest - from; velocity = 0 }
      if (to + shift > highest) { shift = highest - to; velocity = 0 }
      from += shift
      to += shift
      chart.dispatchAction({ type: 'dataZoom', dataZoomIndex: 0, startValue: from, endValue: to })
      fling = Math.abs(velocity) / unit < 0.02 ? 0 : requestAnimationFrame(step)
    }
    fling = requestAnimationFrame(step)
  }
  function pressStart() {
    pressed = true
    stopFling()
    samples.length = 0
  }
  function pressEnd(event: Event) {
    if (!pressed) return
    pressed = false
    if (event.type === 'pointerup') startFling()
    invalidate()
  }
  // Candle spacing is a whole number of CSS pixels, so every candle rounds the same way.
  function plotWidth() { return host.clientWidth - plotLeft - plotRight }
  function windowSpan() {
    if (!mobile || zoomed || previewBaseSpan !== undefined) return span
    return plotWidth() * duration / Math.max(2, Math.round(plotWidth() * duration / span))
  }
  function whole(time: number) {
    const unit = span / plotWidth()
    return Math.round(time / unit) * unit
  }
  function zoomAt(clientX: number, clientY: number, factor: number) {
    if (liveEnd === undefined || !data.bars.length) return false
    const rect = host.getBoundingClientRect()
    const point = [clientX - rect.left, clientY - rect.top]
    if (!chart.containPixel({ seriesIndex: keys.map((_, i) => i) }, point)) return false
    const anchor = chart.convertFromPixel({ xAxisIndex: 0 }, point[0]) as number
    const end = follow ? liveEnd : last!
    const start = follow ? end - span : first!
    const scale = Math.max(data.seconds * 3000 / span, factor)
    chart.dispatchAction({ type: 'dataZoom', dataZoomIndex: 0,
      startValue: anchor + (start - anchor) * scale, endValue: anchor + (end - anchor) * scale })
    return true
  }
  function wheel(event: WheelEvent) {
    if (mobile) return
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? host.clientHeight : 1
    const pixels = Math.max(-120, Math.min(120, event.deltaY * unit))
    if (pixels && zoomAt(event.clientX, event.clientY, Math.exp(pixels * 0.00062))) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  let pinchDistance = 0
  let pinchFrame = 0, pinchScale = 1, pinchX = 0, pinchY = 0
  function pinch(event: TouchEvent) {
    if (event.touches.length !== 2) { pinchDistance = 0; return }
    const [a, b] = Array.from(event.touches)
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
    const previous = pinchDistance
    pinchDistance = distance
    if (event.type !== 'touchmove' || !previous || !distance) return
    pinchX = (a.clientX + b.clientX) / 2
    pinchY = (a.clientY + b.clientY) / 2
    pinchScale *= (previous / distance) ** 0.62
    if (!pinchFrame) pinchFrame = requestAnimationFrame(() => {
      zoomAt(pinchX, pinchY, pinchScale)
      pinchFrame = 0
      pinchScale = 1
    })
    event.preventDefault()
    event.stopPropagation()
  }
  const gestures = new AbortController()
  document.addEventListener('visibilitychange', () => { resetMotion(); invalidate() }, {signal: gestures.signal})
  const listener = { capture: true, passive: false, signal: gestures.signal }
  viewport.addEventListener('change', () => {
    resetMotion()
    mobile = viewport.matches
    plotLeft = mobile ? -4 : 12
    plotRight = mobile ? 0 : 66
    priceGuide.style.left = plotLeft + 'px'
    priceGuide.style.right = plotRight + 'px'
    structural = true
    zoomed = false
    invalidate()
  }, {signal: gestures.signal})
  host.addEventListener('pointerdown', pressStart, { capture: true, signal: gestures.signal })
  window.addEventListener('pointerup', pressEnd, { signal: gestures.signal })
  window.addEventListener('pointercancel', pressEnd, { signal: gestures.signal })
  host.addEventListener('wheel', wheel, listener)
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const)
    host.addEventListener(type, pinch, listener)
  function notify() {
    if (audio?.state === 'running') {
      const tone = audio.createOscillator(),
        gain = audio.createGain()
      gain.gain.value = 0.06
      tone.connect(gain)
      gain.connect(audio.destination)
      tone.start()
      tone.stop(audio.currentTime + 0.12)
    }
    navigator.vibrate?.(100)
  }
  chart.getZr().on('click', (event) => {
    const xy = [event.offsetX, event.offsetY]
    if (!chart.containPixel({ gridIndex: 0 }, xy)) return
    const p = chart.convertFromPixel({ gridIndex: 0 }, xy) as Point
    if (tool === 'alarm') {
      alarms.push(p[1])
      saveAlerts()
      invalidate()
    }
    if (tool === 'trend') {
      if (pending) {
        trends.push([pending, p])
        pending = undefined
        invalidate()
      } else pending = p
    }
  })
  type PriceRange = {min: number; max: number}
  let priceView: PriceRange | undefined
  let priceTarget: PriceRange | undefined
  let priceFrom: PriceRange | undefined
  let priceStart = 0
  function ease(progress: number) {
    return progress * progress * (3 - 2 * progress)
  }
  // ECharts supplies the visible price extent, including overlays, after time-axis filtering.
  function priceBound(extent: PriceRange, side: keyof PriceRange) {
    if (!follow || !Number.isFinite(extent.min) || !Number.isFinite(extent.max)) return undefined
    const range = Math.max(extent.max - extent.min, 8 * 10 ** -precision)
    const target = priceTarget ?? priceView
    const height = target ? target.max - target.min : 0
    if (!target || (!pressed && (extent.min < target.min + height * 0.14 ||
        extent.max > target.max - height * 0.14 || range < height * 0.37))) {
      const middle = (extent.min + extent.max) / 2
      const next = {min: middle - range * 0.84, max: middle + range * 0.84}
      if (!priceView || reducedMotion.matches) {
        priceView = next
        priceTarget = undefined
      } else {
        priceFrom = priceView
        priceTarget = next
        priceStart = performance.now()
        invalidate()
      }
    }
    return priceView?.[side]
  }
  let preferences: Preferences = {}
  let cloud: number[][] = []
  let studyRevision = -1
  let studyColumns: Record<string,number[][]> = {}
  function layout() {
    const panes = ['price']
    if (indicators.includes('Volume')) panes.push('volume')
    const enabled = specs.filter(s=>indicators.includes(s.name))
    panes.push(...enabled.filter(s=>s.group==='Oscillators').map(s=>s.name))
    const available = 91,
      small = panes.length === 2 ? 17 : Math.min(13,55/Math.max(1,panes.length-1))
    let top = 3
    const grids = panes.map((_, n) => {
      const height = n ? small : available - small * (panes.length - 1)
      const v = { ...(mobile ? {outerBoundsMode: 'none', show: false} : {}), left: plotLeft, right: plotRight, top: top + '%', height: height - 2 + '%' }
      top += height
      return v
    })
    keys = [style === 'Candlestick' ? 'candle' : 'close']
    if (indicators.includes('Volume')) keys.push('volume')
    for (const s of enabled) keys.push(...s.lines.map(l=>s.id+'.'+l.k))
    return {
      animation: false,
      useUTC: !mobile,
      textStyle: { color: ink },
      tooltip: { show: !mobile, showContent: !mobile, trigger: 'axis', renderMode: 'richText', backgroundColor: color('bg'), textStyle: { color: ink }, valueFormatter: (value: number) => Number(value).toFixed(precision) },
      axisPointer: { link: [{ xAxisIndex: 'all' }] },
      grid: grids,
      xAxis: panes.map((_, gridIndex) => ({
        type: 'time',
        ...(mobile ? {axisLine: {show: false}, axisTick: {show: false}, splitNumber: Math.max(2, Math.round(host.clientWidth / 125))} : {}),
        // Top-facing ticks extend the native time grid at the same timestamps.
        ...(mobile && gridIndex === 0 ? {
          position: 'top',
          axisLine: {show: false, onZero: false},
          axisTick: {show: true, length: Math.min(12, host.clientHeight * 0.03),
            lineStyle: {color: new graphic.LinearGradient(0, 0, 0, 1, [
              {offset: 0, color: 'transparent'}, {offset: 1, color: gridColor}
            ]), opacity: 0.6}}
        } : {}),
        min: () => Math.min(data.bars[0].t, (liveEnd ?? data.bars[0].t) - span),
        max: () => data.bars.at(-1)!.t + span * (restRoom + minRoom),
        gridIndex,
        axisLabel: { show: gridIndex === panes.length - 1,
          ...(mobile && gridIndex === 0 ? {inside: true, margin: host.clientHeight * parseFloat(grids[0].height) / 100 + 8} : {}),
          color: ink, hideOverlap: true,
          ...(mobile ? {formatter: (ms: number) => localTime.format(ms), showMinLabel: false, showMaxLabel: false} : {}) },
        splitLine: { show: true, showMinLine: !mobile, showMaxLine: !mobile, lineStyle: { color: gridColor, opacity: 0.6 } }
      })),
      yAxis: panes.map((name, gridIndex) => ({
        name: name === 'price' ? '' : name,
        gridIndex,
        position: 'right',
        scale: true,
        ...(name === 'price' ? {min: (e: PriceRange) => priceBound(e, 'min'), max: (e: PriceRange) => priceBound(e, 'max')} : {}),
        splitNumber: gridIndex ? 2 : 5,
        ...(mobile ? {axisLine: {show: false}, axisTick: {show: false}} : {}),
        axisLabel: { color: ink, ...(mobile ? {inside: true, margin: 4, hideOverlap: true,
          ...(name === 'price' ? {formatter: (value: number) => value.toFixed(precision)} : {})} : {}) },
        splitLine: { showMinLine: !mobile, lineStyle: { color: gridColor } }
      })),
      dataZoom: [{
        type: 'inside',
        xAxisIndex: panes.map((_, n) => n),
        zoomOnMouseWheel: !mobile,
        moveOnMouseWheel: false,
        ...(mobile ? { throttle: 0 } : {}),
        filterMode: 'weakFilter'
      }],
      series: keys.map((key) => {
        const [id,lineKey]=key.split('.')
        const spec=enabled.find(s=>s.id===id)
        const settings=spec && (preferences[spec.name] ?? defaults(spec))
        const line=settings?.lines[lineKey]
        const panel=key==='volume'?1:spec?.group==='Oscillators'?panes.indexOf(spec.name):0
        const histogram=id==='macd' && lineKey.startsWith('hist')
        const levels=spec?.lines[0].k===lineKey && settings ? ['ob','os','up','lo','level'].filter(k=>k in settings.fields) : []
        return {
          id: key === 'close' ? style : key,
          name: key,
          type: key === 'candle' ? 'candlestick' : key === 'volume' || histogram ? 'bar' : id==='sar' ? 'scatter' : 'line',
          xAxisIndex: panel,
          yAxisIndex: panel,
          encode: { x: 0, y: key === 'candle' ? [1, 2, 3, 4] : 1 },
          showSymbol: false,
          symbolSize: line ? line.w+2 : undefined,
          ...(histogram ? {barGap:'-100%',barMaxWidth:line?.w} : {}),
          ...(levels.length ? {markLine:{silent:true,symbol:'none',data:levels.map(k=>({yAxis:settings!.fields[k]}))}} : {}),
          sampling: 'lttb',
          animation: key === 'candle' && !mobile && !reducedMotion.matches,
          animationDuration: 0,
          animationDurationUpdate: 180,
          animationEasingUpdate: 'linear',
          large: key === 'candle',
          largeThreshold: 1600,
          areaStyle: key === 'close' && style === 'Area' ? { opacity: 0.22 } : undefined,
          lineStyle: { width: line?.w ?? 1.5, color:line?.color },
          itemStyle:
            key === 'candle'
              ? { color: up, color0: down, borderColor: up, borderColor0: down }
              : key === 'volume'
                ? { color: (p: { value: number[] }) => (p.value[2] > 0 ? up : down) }
                : line ? {color:line.color} : undefined
        }
      })
    }
  }
  function candleWidth() {
    const width = Math.max(1, plotWidth() * duration / span * 0.8)
    return mobile ? Math.max(1, Math.floor(width)) : width
  }
  function ready() {
    return Boolean(host.clientWidth && host.clientHeight && data.bars.length)
  }
  function tick(now: number) {
    frame = 0
    if (!mobile && !slide && !priceTarget && now - lastFlush < 100) {
      frame = requestAnimationFrame(tick)
      return
    }
    lastFlush = now
    flush(now)
    if (dirty && ready()) frame = requestAnimationFrame(tick)
  }
  let viewSignature = ''
  function flush(now: number) {
    if (!dirty || !ready()) return
    dirty = false
    const bar = data.bars.at(-1)!
    const previewEnd = previewExpiry ?? (previewDuration === undefined ? undefined : bar.t + previewDuration * 1000)
    const lead = Math.max(0, (previewEnd ?? bar.t) - bar.t)
    if (follow) {
      if (mobile && fitPreview) {
        const base = previewBaseSpan ?? span
        const required = lead > base * (restRoom - minRoom)
          ? lead / (restRoom - minRoom) + duration
          : base
        previewBaseSpan = required > base ? base : undefined
        if (required !== span) {
          span = required
          liveEnd = undefined
          slide = undefined
        }
      }
      span = windowSpan()
      const target = mobile ? whole(bar.t + span * restRoom) : bar.t + span * restRoom
      liveEnd ??= target
      const rightmost = bar.t + (candleWidth() / 2) * span / plotWidth()
      if (!slide && !pressed && liveEnd - rightmost <= Math.max(span * minRoom, duration))
        slide = { from: liveEnd, to: target, t0: now }
      if (slide) {
        const progress = reducedMotion.matches ? 1 : Math.min(1, (now - slide.t0) / horizontalSlideMs)
        liveEnd = progress < 1
          ? slide.from + (slide.to - slide.from) * ease(progress)
          : slide.to
        if (progress < 1) dirty = true
        else slide = undefined
      }
    }
    if (priceTarget && priceFrom) {
      const progress = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, (now - priceStart) / priceSlideMs))
      const t = ease(progress)
      priceView = {
        min: priceFrom.min + (priceTarget.min - priceFrom.min) * t,
        max: priceFrom.max + (priceTarget.max - priceFrom.max) * t
      }
      if (progress < 1) dirty = true
      else priceTarget = undefined
    }
    fitPreview = false
    const end = follow ? liveEnd : last
    const start = follow ? liveEnd! - span : first
    if (!slide) reportOffscreen(start, end)
    publish(start, end)
    const config = structural ? layout() : undefined
    const active = trades.filter((t) => t.outcome === 'OPEN')
    const desktopTrades = mobile ? [] : active
    const marks = desktopTrades.map((t) => {
      const delta = (bar.c - t.entry / 100000) * (t.direction === 'UP' ? 1 : -1)
      const pnl = delta === 0 ? 0 : delta > 0 ? (t.stake * t.payoutBps) / 10000 : -t.stake
      return {
        coord: [t.entryAt ? Date.parse(t.entryAt) : t.entrySecond * 1000, t.entry / 100000],
        value:
          Math.max(0, Math.ceil((Date.parse(t.expiresAt) - (Date.now() + clockOffset)) / 1000)) +
          's ' +
          (pnl >= 0 ? '+' : '') +
          (pnl / 100).toFixed(2)
      }
    })
    if (studyRevision !== data.revision) {
      studyColumns = {}
      for (const spec of specs) if (indicators.includes(spec.name)) {
        Object.assign(studyColumns,study(spec,preferences[spec.name] ?? defaults(spec),data.bars,duration))
      }
      const a = studyColumns['ichimoku.spanA'] ?? []
      const b = studyColumns['ichimoku.spanB'] ?? []
      cloud = a.slice(1).map(([time,value],i)=>[a[i][0],a[i][1],b[i][1],time,value,b[i+1][1]])
      studyRevision = data.revision
    }
    const signatures = keys.map((key) => {
      const values = studyColumns[key] ?? data.columns[key] ?? []
      return values.length + '|' + values[0]?.[0] + '|' + values.at(-1)?.join(',')
    })
    const previewVisible = mobile && previewEnd !== undefined && previewEnd > bar.t
    const guideData = [[bar.t, bar.c, 0, Number(previewVisible), bar.l, bar.h]]
    if (previewVisible) guideData.push([previewEnd, bar.c, 1, 1])
    const next = [start, end, priceView?.min, priceView?.max, signatures.join('#'), bar.t, previewVisible ? previewEnd : '', bar.c, host.clientWidth, host.clientHeight,
      JSON.stringify(marks), alarms.join(), active.map((t) => t.id).join(), trends.length].join('|')
    pushedSpan = end! - start!
    if (!structural && next === viewSignature) return
    const hold = !config && !slide && (pressed || performance.now() - touched < 200)
    viewSignature = hold ? '' : next
    const series = keys.flatMap((key, n) => {
      const values = studyColumns[key] ?? data.columns[key] ?? []
      const signature = signatures[n]
      if (n && !structural && drawn.get(key) === signature) return []
      drawn.set(key, signature)
      return [
        {
          ...config?.series[n],
          id: key === 'close' ? style : key,
          data: mobile && key === 'candle' ? values.slice(0, -1) : values,
          ...(key === 'candle' ? { barWidth: candleWidth() } : {}),
          ...(n === 0
            ? {
                markLine: {
                  symbol: 'none',
                  silent: true,
                  lineStyle: { type: 'dashed' },
                  label: { position: 'insideEndTop' },
                  data: [
                    ...alarms.map((yAxis) => ({ yAxis, name: 'Alarm', label: { formatter: 'Alarm' } })),
                    ...desktopTrades.map((t) => ({
                      yAxis: t.entry / 100000,
                      label: { formatter: 'Entry #' + t.id }
                    })),
                    ...desktopTrades.map((t) => ({
                      xAxis: Date.parse(t.expiresAt),
                      lineStyle: { type: 'solid' },
                      label: { show: false }
                    }))
                  ]
                },
                markPoint: { symbolSize: 9, label: { position: 'top', formatter: '{c}' }, data: marks }
              }
            : {})
        }
      ]
    })
    hasAxes = true
    chart.setOption(
      {
        ...config,
        series: [...series, {
          id: 'ichimoku-cloud', type: 'custom', silent: true, clip: true, z: 1,
          tooltip: {show:false}, encode: {x:[0,3], y:[1,2,4,5]}, data: cloud,
          renderItem: (_:unknown, api:{value:(k:number)=>number;coord:(v:number[])=>number[]})=>{
            const point=(x:number,y:number)=>api.coord([api.value(x),api.value(y)])
            const line=api.value(4)>=api.value(5)?'spanA':'spanB'
            const fill=preferences['Ichimoku Cloud']?.lines[line].color ?? (line==='spanA'?'#33cc00':'#e09600')
            return {type:'polygon',shape:{points:[point(0,1),point(3,4),point(3,5),point(0,2)]},style:{fill,opacity:0.16}}
          }
        }, {
          id: 'trade-segments',
          ...(structural ? {
            type: 'custom', zlevel: 2, z: 4, silent: true, clip: true, tooltip: { show: false },
            encode: { x: [0, 1], y: 2 },
            renderItem: (_params: unknown, api: {value: (dimension: number) => number; coord: (point: number[]) => number[]}) => {
              const price = api.value(2)
              const [x1, y] = api.coord([api.value(0), price])
              const [x2] = api.coord([api.value(1), price])
              const stroke = api.value(3) ? up : down
              return {
                type: 'group',
                children: [
                  { type: 'line', shape: { x1, x2, y1: y, y2: y }, style: { stroke, lineWidth: 1.25 } },
                  ...[x1, x2].map(cx => ({
                    type: 'circle', shape: { cx, cy: y, r: 2.5 },
                    style: { fill: '#fff', stroke, lineWidth: 1.5 }
                  }))
                ]
              }
            }
          } : {}),
          data: mobile ? active.map(t => [data.candleStart(t.entryAt ? Date.parse(t.entryAt) : t.entrySecond * 1000),
            data.candleStart(Date.parse(t.expiresAt)), t.entry / 100000, Number(t.direction === 'UP')]) : []
        }, {
          id: 'candle-guide',
          ...(structural ? {
            type: 'custom', z: 1, silent: true, clip: true, tooltip: { show: false },
            // Include the overlaid candle’s true extrema in the price scale.
            encode: { x: 0, y: mobile && style === 'Candlestick' ? [4, 5] : -1 },
            renderItem: (params: { coordSys: { x: number; y: number; width: number; height: number } }, api: {
              value: (dimension: number) => number; coord: (point: number[]) => number[]
            }) => {
              const [x] = api.coord([api.value(0), api.value(1)])
              const { x: left, y: top, width, height } = params.coordSys
              const expiry = api.value(2) === 1
              const label = expiry ? 'End of trade' : 'Beginning of trade'
              const alignRight = !expiry
              const line = { type: 'line' as const, shape: { x1: x, x2: x, y1: top, y2: top + height },
                style: { stroke: ink, opacity: expiry ? 0.65 : 0.8, lineWidth: 1,
                  lineDash: expiry ? undefined : [4, 3] } }
              if (!api.value(3) || (alignRight ? x - left < 145 : left + width - x < 78)) return line
              return { type: 'group', children: [line, { type: 'text', style: {
                x: x + (alignRight ? -5 : 5), y: top + 6, text: label,
                align: alignRight ? 'right' : 'left', fill: ink, fontSize: 10
              } }] }
            }
          } : {}),
          data: guideData
        }],
        dataZoom: [{
          ...config?.dataZoom[0],
          ...(hold ? {} : { startValue: start, endValue: end })
        }],
        graphic: trends.map(([a, b], index) => {
          const [x1, y1] = chart.convertToPixel({ gridIndex: 0 }, a) as Point
          const [x2, y2] = chart.convertToPixel({ gridIndex: 0 }, b) as Point
          return {
            id: 'trend' + index,
            type: 'line',
            silent: true,
            shape: { x1, y1, x2, y2 },
            style: { stroke: ink, lineWidth: 2 }
          }
        })
      },
      {
        notMerge: false,
        lazyUpdate: true,
        ...(structural ? { replaceMerge: ['series', 'grid', 'xAxis', 'yAxis'] } : {})
      }
    )
    structural = false
  }
  // Let the drawer slide at display refresh rate while batching expensive chart layouts.
  let resizeTimer = 0
  const resize = new ResizeObserver(() => {
    if (resizeTimer) return
    resizeTimer = window.setTimeout(() => {
      resizeTimer = 0
      if (chart.getWidth() === host.clientWidth && chart.getHeight() === host.clientHeight) return
      if (mobile) structural = true
      chart.resize()
      invalidate()
    }, 32)
  })
  resize.observe(host)
  return {
    resetMotion,
    update(price: number, ts?: number, offset?: number) {
      const bar = data.bars.at(-1)
      const now = performance.now()
      if (bar && mobile && style === 'Candlestick') {
        const fresh = ts === undefined || Date.now() + (offset ?? clockOffset) - ts < tickMs
        if (document.hidden || reducedMotion.matches || !fresh || now - lastArrival > tickMs * 2) {
          glide = undefined
        } else if (liveBarTime !== bar.t || previous !== bar.c) {
          const from = liveBarTime === bar.t ? displayed ?? bar.o : bar.o
          glide = from === bar.c ? undefined : {from, to:bar.c, start:now}
        }
        liveBarTime = bar.t
        lastArrival = now
      }
      if (ts !== undefined) {
        clockOffset = offset ?? ts - Date.now()
      }
      if (previous !== undefined) {
        const old = previous
        const count = alarms.length
        alarms = alarms.filter((level) => {
          if (old !== price && (old - level) * (price - level) <= 0) {
            onAlarm(level)
            notify()
            return false
          }
          return true
        })
        if (count !== alarms.length) saveAlerts()
      }
      previous = price
      invalidate()
    },
    settings(s: Style, i: string[], next:Preferences = {}) {
      if (s !== style) resetMotion()
      style = s
      studyRevision = -1
      preferences = next
      indicators = i
      structural = true
      invalidate()
    },
    tool(value: string) {
      tool = value
      pending = undefined
      if (value === 'alarm' && typeof AudioContext !== 'undefined') {
        audio ??= new AudioContext()
        void audio.resume().catch(() => {})
      }
    },
    clear() {
      alarms = []
      saveAlerts()
      invalidate()
    },
    live() {
      const from = follow ? liveEnd : last
      priceView = priceTarget = undefined
      follow = true
      if (mobile && from !== undefined) {
        span = windowSpan()
        liveEnd = from
        slide = { from, to: whole(data.bars.at(-1)!.t + span * restRoom), t0: performance.now() }
      } else liveEnd = undefined
      reportOffscreen(undefined, undefined)
      invalidate()
    },
    preview(seconds?: number, expiry?: number) {
      previewDuration = seconds
      previewExpiry = expiry
      fitPreview = true
      invalidate()
    },
    trades(next: Prediction[]) {
      trades = next
      window.clearInterval(countdown)
      if (trades.some(t => t.outcome === 'OPEN')) countdown = window.setInterval(invalidate, 250)
      invalidate()
    },
    result(t: Prediction) {
      if (t.exit === null || !t.exitSecond || !chart.getOption()) return
      if (mobile) {
        resultQueue.push(t)
        if (!resultTimeout) showNextResult()
        return
      }
      const [x, y] = chart.convertToPixel({ gridIndex: 0 }, [Date.parse(t.expiresAt), t.exit / 100000]) as Point
      const node = document.createElement('div'),
        net = (t.credit - t.stake) / 100
      node.className = 'chart-result'
      node.style.cssText = 'left:' + x + 'px;top:' + y + 'px;color:' + (net >= 0 ? up : down)
      node.textContent = (net < 0 ? '−' : '+') + '$' + Math.abs(net).toFixed(2)
      const accessible = document.createElement('span')
      accessible.className = 'sr-only'
      accessible.textContent = 'Trade #' + t.id + ' result'
      node.prepend(accessible)
      node.setAttribute('role', 'status')
      node.onanimationend = () => node.remove()
      host.append(node)
    },
    dispose() {
      window.clearInterval(candleClock)
      window.clearTimeout(resultTimeout)
      resultCard?.remove()
      window.clearInterval(countdown)
      resetMotion()
      gestures.abort()
      cancelAnimationFrame(pinchFrame)
      cancelAnimationFrame(frame)
      stopFling()
      window.clearTimeout(settle)
      resize.disconnect()
      window.clearTimeout(resizeTimer)
      void audio?.close()
      priceGuide.remove()
      chart.dispose()
    }
  }
}
