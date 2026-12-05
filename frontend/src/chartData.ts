export const ticksPerSecond = 2
export const tickMs = 1000 / ticksPerSecond
export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number }
export type Tick = { ts: number; sentAt?: number; price: number; seq: number; candle?: Bar }
export type Style = 'Candlestick' | 'Line' | 'Area'
export type Point = [number, number]
export class ChartData {
  bars: Bar[] = []
  revision = 0
  columns: Record<string, number[][]> = {}
  constructor(readonly seconds: number) {}
  put(bar: Bar) {
    const tail = this.bars.at(-1)
    if (tail && bar.t < tail.t) return
    const index = tail?.t === bar.t ? this.bars.length - 1 : this.bars.length
    this.bars[index] = bar
    this.revision++
    const row = (key: string, ...values: number[]) => {
      ;(this.columns[key] ??= [])[index] = [bar.t, ...values]
    }
    row('candle', bar.o, bar.c, bar.l, bar.h)
    row('close', bar.c)
    row('volume', bar.v, bar.c >= bar.o ? 1 : -1)
    if (this.bars.length > 3000) {
      this.bars.shift()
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
