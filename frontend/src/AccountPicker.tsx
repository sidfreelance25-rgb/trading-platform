import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { api, errorText, units } from './api'

export type TradingAccount = {
  name: string
  type: 'demo' | 'real'
  balance: number | null
  selected: boolean
  unavailable?: string
}

export function AccountPicker({balance, real = false}: {balance: number | null; real?: boolean}) {
  const [open, setOpen] = useState(false)
  const [accounts, setAccounts] = useState<TradingAccount[]>([])
  const [error, setError] = useState('')
  const [switching, setSwitching] = useState(false)
  async function select(account: TradingAccount) {
    if (account.selected) { setOpen(false); trigger.current?.focus(); return }
    setSwitching(true)
    setError('')
    try {
      await api('/trading-accounts/selected', {method: 'PUT', body: JSON.stringify({type: account.type})})
      window.dispatchEvent(new Event('trading-account-change'))
      try { localStorage.setItem('trading-account-change', String(Date.now())) } catch { /* Storage may be disabled. */ }
      setOpen(false)
    } catch (err) { setError(errorText(err)) }
    finally { setSwitching(false) }
  }
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setError('')
    setAccounts([])
    api<TradingAccount[]>('/trading-accounts', {signal: controller.signal})
      .then(items => { if (!controller.signal.aborted) setAccounts(items) })
      .catch(reason => { if (!controller.signal.aborted) setError(errorText(reason)) })
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus() }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      controller.abort()
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return <div className="trading-account-choice" ref={root}>
    <button ref={trigger} type="button" aria-label={real ? 'Trading accounts, Broker account, Real' : 'Trading accounts, Practice account, Demo, ' + units(balance ?? 0)}
      aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={18}/></button>
    {open && <section aria-label="Trading accounts" className="trading-account-options">
      {accounts.map(account => <button type="button" key={account.type} disabled={switching}
        aria-current={account.selected || undefined} onClick={() => void select(account)}>
        <span><strong>{account.name}</strong><small>{account.type.toUpperCase()} · {account.unavailable ?? (account.type === 'demo' ? 'Virtual funds' : 'Broker connected')}</small></span>
        <b>{account.balance === null ? '—' : units(account.selected && balance !== null ? balance : account.balance)}</b>
        {account.selected && <Check size={16}/>}
      </button>)}
      {error ? <p role="alert">{error}</p> : !accounts.length && <p role="status">Loading accounts…</p>}
    </section>}
  </div>
}
