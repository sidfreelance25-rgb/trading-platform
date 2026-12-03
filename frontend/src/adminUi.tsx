import { useEffect, useId, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { units } from './api'

export type Tone = 'neutral' | 'positive' | 'negative' | 'warning' | 'info'

export const signed = (minor: number) => (minor > 0 ? '+' : minor < 0 ? '−' : '') + units(Math.abs(minor))
export const tone = (minor: number): Tone => (minor > 0 ? 'positive' : minor < 0 ? 'negative' : 'neutral')
export const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0)
export const whenText = (value: string | null | undefined) => (value ? new Date(value).toLocaleString() : '—')
export const dayText = (value: string | null | undefined) => (value ? new Date(value).toLocaleDateString() : '—')

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return <header className="adm-page-head">
    <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
    {actions && <div className="adm-page-actions">{actions}</div>}
  </header>
}

export function Card({ title, hint, actions, children, className = '' }: {
  title?: string; hint?: string; actions?: ReactNode; children: ReactNode; className?: string
}) {
  return <section className={'adm-card ' + className}>
    {(title || actions) && <div className="adm-card-head">
      <div>{title && <h2>{title}</h2>}{hint && <p>{hint}</p>}</div>
      {actions}
    </div>}
    {children}
  </section>
}

export function Kpi({ label, value, sub, valueTone = 'neutral', icon }: {
  label: string; value: ReactNode; sub?: ReactNode; valueTone?: Tone; icon?: ReactNode
}) {
  return <div className="adm-kpi">
    <div className="adm-kpi-top"><span>{label}</span>{icon && <i aria-hidden="true">{icon}</i>}</div>
    <strong className={'adm-tone-' + valueTone}>{value}</strong>
    {sub && <small>{sub}</small>}
  </div>
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={'adm-badge adm-badge-' + tone}>{children}</span>
}

export function Alert({ kind, children }: { kind: 'error' | 'success' | 'info'; children: ReactNode }) {
  return <p role={kind === 'error' ? 'alert' : 'status'} className={'adm-alert adm-alert-' + kind}>{children}</p>
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="adm-empty">{children}</div>
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const id = useId()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return <div className="adm-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="adm-modal" role="dialog" aria-modal="true" aria-labelledby={id}>
      <div className="adm-modal-head"><h2 id={id}>{title}</h2>
        <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={18}/></button>
      </div>
      {children}
    </div>
  </div>
}

const spreadsheetCell = (value: string | number) => {
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? "'" + value : String(value)
  return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text
}

export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const blob = new Blob(['\uFEFF' + rows.map(row => row.map(spreadsheetCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
