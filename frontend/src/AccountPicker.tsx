import { useEffect, useId, useRef, useState } from 'react'
import { GraduationCap, Wallet, ChevronDown } from 'lucide-react'
import { api, errorText, units } from './api'

export type TradingAccount = {
  name: string
  type: 'demo' | 'real'
  balance: number | null
  selected: boolean
  owner?: string
  ownerId?: string
  unavailable?: string
}

export function AccountPicker({balance, real = false, onWallet}: {balance: number | null; real?: boolean; onWallet?: () => void}) {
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
  const panelId = useId()
  const selected = accounts.find(account => account.selected)
  const amount = balance === null ? '—' : units(balance)
  const Icon = real ? Wallet : GraduationCap
  return <div className="trading-account-choice" ref={root}>
    <button ref={trigger} type="button" className="balance account-balance-trigger"
      aria-label={'Trading accounts, ' + (real ? 'Real' : 'Demo') + ', ' + amount}
      aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
      <Icon size={19}/><span>{real ? 'REAL' : 'DEMO'}</span><strong>{amount}</strong><ChevronDown size={16}/>
    </button>
    {open && <section id={panelId} aria-label="Trading accounts" className="trading-account-options">
      {selected && <div className="account-picker-profile">
        <strong>{selected.owner?.endsWith('@guest.invalid') ? 'Guest trader' : selected.owner}</strong>
        <small>Account ID · {selected.ownerId}</small>
      </div>}
      {['real','demo'].map(type => {
        const account = accounts.find(item => item.type === type)
        if (!account) return null
        return <button type="button" className="account-option" key={type} disabled={switching}
          aria-pressed={account.selected} onClick={() => void select(account)}>
          <span className="account-radio" aria-hidden="true"/>
          <span><span>{type === 'real' ? 'Live Account' : 'Demo Account'}</span>
            <strong>{account.balance === null ? '—' : units(account.selected && balance !== null ? balance : account.balance)}</strong>
            <small>{account.unavailable ?? (type === 'demo' ? 'Virtual funds' : 'Real funds')}</small></span>
        </button>
      })}
      {onWallet && <button className="account-wallet-link" onClick={() => { setOpen(false); onWallet() }}>Wallet activity</button>}
      {error ? <p role="alert">{error}</p> : !accounts.length && <p role="status">Loading accounts…</p>}
    </section>}
  </div>
}
