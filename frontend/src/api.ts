export type InstrumentCategory = 'currencies' | 'crypto' | 'commodities' | 'stocks'

export type Instrument = {
  change24h?: number
  category?: InstrumentCategory
  id: string; name: string; enabled: boolean; payoutBps: number; source: string; modelVersion: string;
}
export type Account = { id: string; email: string; role: string; balance: number; version: number }
export type Prediction = {
  accountType: 'demo' | 'real';
  id: number; instrument: string; direction: 'UP' | 'DOWN'; stake: number; duration: number;
  payoutBps: number; entry: number; entrySecond: number; entryAt?: string; settledAt?: string | null; expiresAt: string;
  outcome: 'OPEN' | 'WIN' | 'LOSS' | 'REFUND' | 'SOLD'; exit: number | null; exitSecond: number | null; credit: number;
}
export type LedgerEntry = { version: number; kind: string; delta: number; balance: number; at: string }
export type AuditEntry = {
  id: number; instrument: string; oldEnabled: boolean; newEnabled: boolean;
  oldPayoutBps: number; newPayoutBps: number; at: string;
}
export type Candle = { time: number; open: number; high: number; low: number; close: number }
export type MarketTick = { sequence: number; serverTime: number; sentAt?: number; price: number; candle: Candle }

export class APIError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers)
  if (options?.body) headers.set('Content-Type', 'application/json')
  if (!headers.has('X-Trading-Account') && /^\/(predictions|orders|sale-quotes|wallet)(?:[/?]|$)/.test(path)) {
    headers.set('X-Trading-Account', 'demo')
  }
  const response = await fetch('/api/v1' + path, {
    ...options,
    signal: options?.signal ?? AbortSignal.timeout(10000),
    headers,
  })
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => null)
  if (!response.ok || data === null) {
    throw new APIError(data?.error || 'The simulator is temporarily unavailable.', response.status)
  }
  return data as T
}

export function socket(path: string) {
  const url = new URL(path, location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return new WebSocket(url)
}

const unitFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 })
export const units = (minor: number) => unitFormatter.format(minor / 100)

export const pricePrecision = (instrument: string) => instrument === 'USDINR-OTC' ? 4 : 5
export const price = (value: number, instrument: string) => (value / 100000).toFixed(pricePrecision(instrument))

export function errorText(error: unknown) {
  return error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'The request timed out. Please try again.'
}

export function requestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-')
}
