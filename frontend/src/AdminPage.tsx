import { useEffect, useState, type ComponentType } from 'react'
import {
  BadgeDollarSign, History, LayoutDashboard, LogOut, ReceiptText, Scale, ShieldAlert, SlidersHorizontal, UserPlus, UserRound, Users,
} from 'lucide-react'
import './admin.css'
import { AdminHistory, type HistoryView } from './AdminHistory'
import { AdminMarkets } from './AdminMarkets'
import { AdminOverview } from './AdminOverview'
import { AdminRisk } from './AdminRisk'
import { AdminUsers, type Customer } from './AdminUsers'
import { AuthPage, Brand } from './Pages'
import { api, APIError, errorText, type Account, type Instrument } from './api'

const groups: { title: string; items: { key: Section; label: string; icon: ComponentType<{ size?: number }> }[] }[] = [
  { title: 'Dashboard', items: [{ key: 'overview', label: 'Overview', icon: LayoutDashboard }] },
  { title: 'Customers', items: [
    { key: 'users', label: 'Users', icon: Users },
    { key: 'create', label: 'Add user', icon: UserPlus },
    { key: 'restrictions', label: 'Access audit', icon: ShieldAlert },
  ] },
  { title: 'Trading', items: [
    { key: 'markets', label: 'Market policies', icon: SlidersHorizontal },
    { key: 'risk', label: 'Risk exposure', icon: Scale },
    { key: 'trades', label: 'Trade transactions', icon: ReceiptText },
  ] },
  { title: 'Finance', items: [{ key: 'transactions', label: 'Wallet transactions', icon: BadgeDollarSign }] },
  { title: 'Compliance', items: [{ key: 'actions', label: 'Admin activity', icon: History }] },
]
type Section = 'overview' | 'users' | 'create' | 'restrictions' | 'markets' | 'risk' | HistoryView

export function AdminPage() {
  const [access, setAccess] = useState<'loading' | 'signed-out' | 'denied' | 'allowed' | 'error'>('loading')
  const [account, setAccount] = useState<Account>()
  const [error, setError] = useState('')
  const [section, setSection] = useState<Section>('overview')
  const [customer, setCustomer] = useState<Customer>()
  const [markets, setMarkets] = useState<Instrument[]>([])
  useEffect(() => {
    const controller = new AbortController()
    api<Account>('/me', { signal: controller.signal }).then(user => {
      setAccount(user)
      setAccess(user.role === 'admin' ? 'allowed' : 'denied')
    }).catch(failure => {
      if (controller.signal.aborted) return
      setError(errorText(failure))
      setAccess(failure instanceof APIError && failure.status === 401 ? 'signed-out' : 'error')
    })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (access !== 'allowed' || section !== 'markets') return
    const controller = new AbortController()
    api<Instrument[]>('/instruments', { signal: controller.signal }).then(setMarkets).catch(failure => {
      if (!controller.signal.aborted) setError(errorText(failure))
    })
    return () => controller.abort()
  }, [access, section])

  const open = (next: Section) => { setCustomer(undefined); setError(''); setSection(next) }
  const signOut = async () => {
    try {
      await api('/auth/logout', { method: 'POST', body: '{}' })
      location.replace('/admin/login')
    } catch (failure) {
      setError(errorText(failure))
    }
  }

  if (access === 'signed-out') return <AuthPage register={false} admin />
  if (access !== 'allowed') return <div className="adm-gate">
    <header className="site-head"><Brand/></header>
    <main className="adm-gate-card">
      <h1>Administration</h1>
      {access === 'loading' && <p role="status">Checking access…</p>}
      {access === 'denied' && <>
        <p role="alert">Administrator access required.</p>
        <div><a className="primary-button" href="/admin/login">Sign in as administrator</a></div>
      </>}
      {error && <p role="alert">{error}</p>}
    </main>
  </div>

  return <div className="adm">
    <aside className="adm-side">
      <div className="adm-side-head"><Brand/><span className="adm-pill">Admin</span></div>
      <nav aria-label="Admin sections" className="adm-nav">
        {groups.map(group => <div className="adm-nav-group" key={group.title}>
          <span className="adm-nav-title">{group.title}</span>
          {group.items.map(({ key, label, icon: Icon }) => <button key={key} type="button" aria-pressed={section === key} onClick={() => open(key)}>
            <Icon size={17}/>{label}
          </button>)}
        </div>)}
      </nav>
      <div className="adm-side-foot">
        <div className="adm-me"><UserRound size={16}/><span title={account?.email}>{account?.email}</span></div>
        <button type="button" className="secondary-button" onClick={() => void signOut()}><LogOut size={15}/> Sign out</button>
      </div>
    </aside>
    <div className="adm-content">
      <main className="adm-main" key={section + (customer?.id ?? '')}>
        {error && <p role="alert" className="adm-alert adm-alert-error">{error}</p>}
        {section === 'overview' && <AdminOverview onOpen={next => open(next)}/>}
        {section === 'risk' && <AdminRisk/>}
        {(section === 'users' || section === 'create' || section === 'restrictions') &&
          <AdminUsers mode={section} onHistory={(user, view) => { setCustomer(user); setSection(view) }}/>}
        {section === 'markets' && <AdminMarkets markets={markets} onChange={value => setMarkets(items => items.map(item => item.id === value.id ? value : item))}/>}
        {(section === 'transactions' || section === 'trades' || section === 'actions') &&
          <AdminHistory view={section} customer={customer} clearCustomer={() => setCustomer(undefined)}/>}
      </main>
    </div>
  </div>
}
