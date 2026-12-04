export const ticksPerSecond = 2
export const tickMs = 1000 / ticksPerSecond
export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number }
export type Tick = { ts: number; sentAt?: number; price: number; seq: number; candle?: Bar }
export const overlays = ['Volume', 'SMA', 'EMA', 'Bollinger', 'RSI', 'MACD'] as const
export type Indicator = (typeof overlays)[number]
export type Style = 'Candlestick' | 'Line' | 'Area'
export type Point = [number, number]
type Stat = ReturnType<typeof calculate>

function ema(previous: number | undefined, value: number, period: number) {
  return previous === undefined ? value : previous + (2 / (period + 1)) * (value - previous)
}
function calculate(
  bars: Bar[],
  index: number,
  previous?: { ema: number; fast: number; slow: number; signal: number; gain: number; loss: number }
) {
  const { c } = bars[index]
  const change = c - (bars[index - 1]?.c ?? c)
  const count = Math.min(index + 1, 20)
  let sum = 0,
    variance = 0
  for (let n = index - count + 1; n <= index; n++) sum += bars[n].c
  const sma = sum / count
  for (let n = index - count + 1; n <= index; n++) variance += (bars[n].c - sma) ** 2
  const width = 2 * Math.sqrt(variance / count)
  const fast = ema(previous?.fast, c, 12),
    slow = ema(previous?.slow, c, 26)
  const macd = fast - slow,
    signal = ema(previous?.signal, macd, 9)
  const period = Math.max(1, Math.min(index, 14))
  const gain = ((previous?.gain ?? 0) * (period - 1) + Math.max(change, 0)) / period
  const loss = ((previous?.loss ?? 0) * (period - 1) + Math.max(-change, 0)) / period
  return {
    sma,
    upper: sma + width,
    lower: sma - width,
    ema: ema(previous?.ema, c, 20),
    fast,
    slow,
    macd,
    signal,
    gain,
    loss,
    rsi: gain + loss ? (100 * gain) / (gain + loss) : 50
  }
}
export class ChartData {
  bars: Bar[] = []
  stats: Stat[] = []
  columns: Record<string, number[][]> = {}
  constructor(readonly seconds: number) {}
  put(bar: Bar) {
    const tail = this.bars.at(-1)
    if (tail && bar.t < tail.t) return
    const index = tail?.t === bar.t ? this.bars.length - 1 : this.bars.length
    this.bars[index] = bar
    const s = (this.stats[index] = calculate(this.bars, index, this.stats[index - 1]))
    const row = (key: string, ...values: number[]) => {
      ;(this.columns[key] ??= [])[index] = [bar.t, ...values]
    }
    row('candle', bar.o, bar.c, bar.l, bar.h)
    row('close', bar.c)
    row('volume', bar.v, bar.c >= bar.o ? 1 : -1)
    for (const key of ['sma', 'ema', 'upper', 'lower', 'macd', 'signal', 'rsi'] as const) row(key, s[key])
    if (this.bars.length > 3000) {
      this.bars.shift()
      this.stats.shift()
      Object.values(this.columns).forEach((column) => column.shift())
    }
  }
  candleStart(timestamp: number) {
    const interval = this.seconds * 1000
    return Math.floor(timestamp / interval) * interval
  }
  tick({ ts, price, candle }: Tick) {
    if (candle) {
      this.put(candle)
      return
    }
    const t = this.candleStart(ts)
    const last = this.bars.at(-1)
    this.put(
      last?.t === t
        ? { ...last, h: Math.max(last.h, price), l: Math.min(last.l, price), c: price, v: last.v + 1 }
        : { t, o: price, h: price, l: price, c: price, v: 1 }
    )
  }
}
