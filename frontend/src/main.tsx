import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/roboto/latin-300.css'
import '@fontsource/roboto/latin-400.css'
import '@fontsource/roboto/latin-500.css'
import '@fontsource/roboto/latin-700.css'
import { Activity, ArrowDownRight, ArrowUpRight, CircleHelp, ChartCandlestick, Info, ChevronDown, LayoutGrid, ArrowUpDown, Flame, ShoppingBag, X, ChevronLeft, UserRound, Wallet } from 'lucide-react'
import { AdminPage } from './AdminPage'
import { FundingPage } from './FundingPage'
import { AccountSessions } from './Operations'
const MarketChart = lazy(() => import('./MarketChart').then(m => ({default:m.MarketChart})))
const ChartDemo = lazy(() => import('./MarketChart').then(m => ({default:m.ChartDemo})))
import { requestId, api, APIError, errorText, price, socket, units, type Account, type Instrument, type LedgerEntry, type Prediction } from './api'
import { Landing, Brand, AuthPage, Profile, DemoButton } from './Pages'
import './styles.css'
import './workspace.css'
import './theme.css'
import './navigator.css'
import './mobile.css'
import { AccountPicker, type TradingAccount } from './AccountPicker'
import { ActiveTradeCards } from './ActiveTradeCards'
import { MobileExpiry } from './MobileExpiry'
import { HomePanel, TradesPanel, FundedPanel, HelpPanel, type QueuedOrder } from './NavigatorPanels'
import { MarketPicker } from './MarketPicker'
const sections = [['Home',LayoutGrid],['Trades',ArrowUpDown],['Funded',Flame],['Market',ShoppingBag],['Help',CircleHelp]] as const
const mobileSections = [sections[0], ['Chart', ChartCandlestick], ...sections.slice(1)] as const
type MobileScreen = typeof sections[number][0] | 'Chart'
type Drawer = typeof sections[number][0] | 'Indicators' | 'Drawing tools'


const minDuration = 5
const maxDuration = 60

function TradingWorkspace() {
  const [mode, setMode] = useState<'demo' | 'real'>()
  const [error, setError] = useState('')
  useEffect(() => {
    let current: AbortController | undefined
    async function refresh() {
      current?.abort()
      const controller = new AbortController()
      current = controller
      try {
        const accounts = await api<TradingAccount[]>('/trading-accounts', {signal: controller.signal})
        if (controller.signal.aborted) return
        const selected = accounts.find(account => account.selected)
        if (!selected) throw new Error('No trading account selected.')
        setMode(selected.type)
        setError('')
      } catch (err) {
        if (controller.signal.aborted) return
        if (err instanceof APIError && err.status === 401) { setMode('demo'); setError('') }
        else { setMode(undefined); setError(errorText(err)) }
      }
    }
    function storage(event: StorageEvent) { if (event.key === 'trading-account-change') void refresh() }
    void refresh()
    window.addEventListener('storage', storage)
    window.addEventListener('focus', refresh)
    window.addEventListener('trading-account-change', refresh)
    const timer = window.setInterval(refresh, 10000)
    return () => {
      current?.abort()
      window.clearInterval(timer)
      window.removeEventListener('storage', storage)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('trading-account-change', refresh)
    }
  }, [])
  if (!mode) return <p role="status">{error || 'Loading trading account…'}</p>
  if (mode === 'demo') return <App/>
  return <main className="real-workspace">
    <header><strong>Broker account · REAL</strong><AccountPicker balance={null} real/></header>
    <section><h1>Real account</h1><p>No broker connected. Live balances, prices and trading are unavailable.</p>
      <button type="button" onClick={async () => {
        try { await api('/auth/logout', {method:'POST', body:'{}'}); location.assign('/') }
        catch (err) { setError(errorText(err)) }
      }}>Sign out</button>
      {error && <p role="alert">{error}</p>}
    </section>
  </main>
}

function App() {
  const [markets, setMarkets] = useState<Instrument[]>([])
  const [marketId, setMarketId] = useState(new URLSearchParams(location.search).get('pair') || 'EURUSD-OTC')
  const [marketError, setMarketError] = useState('')
  const [account, setAccount] = useState<Account>()
  const [predictions, setPredictions] = useState<Prediction[]>([])
  const [ledger, setLedger] = useState<LedgerEntry[]>([])
  const [tab, setTab] = useState<'trade' | 'info' | 'positions' | 'wallet' | 'security'>(new URLSearchParams(location.search).get('section') === 'wallet' ? 'wallet' : 'trade')
  const [mobileScreen, setMobileScreen] = useState<MobileScreen>('Chart')
  const screen = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const update = () => {
      screen.current?.style.setProperty('--visual-height', `${viewport.height}px`)
      screen.current?.style.setProperty('--visual-top', `${viewport.offsetTop}px`)
      screen.current?.style.setProperty('--visual-bottom', `${Math.max(0, innerHeight - viewport.height - viewport.offsetTop)}px`)
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [])
  function showMobile(next: MobileScreen) {
    setTab('trade')
    setMobileScreen(next)
  }
  const [desktop,setDesktop] = useState(()=>matchMedia('(min-width:701px)').matches)
  const [tradeSection,setTradeSection] = useState('Active')
  const [drawer,setDrawer] = useState<Drawer|null>(null)
  const [lastDrawer,setLastDrawer] = useState<Drawer>('Home')
  const [analysisHost,setAnalysisHost] = useState<HTMLDivElement|null>(null)
  const rail = useRef<HTMLElement>(null)
  function showDrawer(next: Drawer|null) {
    if (next === 'Trades') setTradeSection('Active')
    if(next) {setLastDrawer(next);setTab('trade')}
    setDrawer(next)
  }
  function closeDrawer() {
    const trigger = rail.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? document.querySelector<HTMLButtonElement>('.ec-control[aria-expanded="true"]')
    setDrawer(null)
    trigger?.focus()
  }
  useEffect(()=>{
    const query = matchMedia('(min-width:701px)')
    function resize() {setDesktop(query.matches);setDrawer(null)}
    query.addEventListener('change',resize)
    return ()=>query.removeEventListener('change',resize)
  },[])
  useEffect(()=>{
    if(!drawer)return
    function escape(e:KeyboardEvent) {if(e.key==='Escape' && !document.querySelector('dialog[open]'))closeDrawer()}
    document.addEventListener('keydown',escape)
    return ()=>document.removeEventListener('keydown',escape)
  },[drawer])
  function accountPage(section:'wallet'|'security') {setDrawer(null);setTab(section)}
  const [duration, setDuration] = useState(60)
  const [expiryMode, setExpiryMode] = useState<'Timer' | 'Time'>('Timer')
  const [expiry,setExpiry] = useState<number|null>(null)
  const [stake, setStake] = useState('25')
  const [orderMode, setOrderMode] = useState<'instant'|'price'|'time'>('instant')
  const [priceDraft, setPriceDraft] = useState<{ pair: string; value: string }>()
  const [timeDraft, setTimeDraft] = useState('')
  const [quote, setQuote] = useState<{ pair: string; value: number }>()
  const onQuote = useCallback((pair: string, value: number) => setQuote({ pair, value }), [])
  const targetInput = useRef<HTMLInputElement>(null)
  const offset = useRef(0)
  const targetText = orderMode === 'time' ? timeDraft : priceDraft?.value ?? ''
  const [orders,setOrders] = useState<QueuedOrder[]>([])
  const [orderRefresh,refreshOrders] = useState(0)
  const orderTarget = orderMode === 'time' ? Date.parse(targetText)/1000 : Math.round(Number(targetText)*100000)
  const validTarget = orderMode === 'instant' || (Number.isSafeInteger(orderTarget) && orderTarget > (orderMode === 'time' ? (Date.now() + offset.current)/1000 : 0))
  const [live, setLive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()
  const [accountError, setAccountError] = useState('')
  const onClock = useCallback((value: number) => { offset.current = value }, [])
  const pending = useRef<{ payload: string; key: string; email: string } | undefined>(undefined)

  const market = markets.find(instrument => instrument.id === marketId) ?? markets[0]
  const pair = market?.id
  useEffect(() => {
    if (orderMode === 'price' && quote && quote.pair === pair && priceDraft?.pair !== pair) {
      setPriceDraft({ pair, value: (quote.value / 100000).toFixed(5) })
    }
  }, [orderMode, pair, priceDraft?.pair, quote])

  function currentTimeText() {
    const now = new Date(Date.now() + offset.current)
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
  }

  function selectMode(mode: 'price' | 'time') {
    if (mode === 'time' && !timeDraft) setTimeDraft(currentTimeText())
    setOrderMode(mode)
  }

  function resetTarget() {
    if (orderMode === 'time') setTimeDraft(currentTimeText())
    else setPriceDraft(undefined)
    targetInput.current?.focus()
  }

  const minor = Math.round(Number(stake) * 100)
  const validStake = /^\d+(\.\d{1,2})?$/.test(stake) && minor >= 100 && minor <= 100000
  const possibleProfit = market && validStake ? Math.floor(minor * market.payoutBps / 10000) : 0

  const loadMarkets = useCallback(async () => {
    try {
      setMarkets(await api<Instrument[]>('/instruments'))
      setMarketError('')
    } catch {
      setMarketError('Markets could not be loaded.')
    }
  }, [])

  useEffect(() => {
    void loadMarkets()
    const controller = new AbortController()
    api<Account>('/me', { signal: controller.signal }).then(user => { if (user.role === 'admin') location.replace('/admin'); else setAccount(user) }).catch(error => {
      if (!controller.signal.aborted && (!(error instanceof APIError) || error.status !== 401)) setAccountError(errorText(error))
    })
    const timer = window.setInterval(() => { void loadMarkets() }, 15000)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [loadMarkets])

  const email = account?.email
  useEffect(() => {
    if (!email) return
    const controller = new AbortController()
    let ws: WebSocket
    let retry = 0

    const connect = async () => {
      try {
        const session = await api<Account>('/me', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]) })
        if (controller.signal.aborted) return
        setAccount(previous => previous?.email === email && previous.version <= session.version ? session : previous)
        ws = socket('/ws/account')
        ws.onmessage = event => {
          const update = JSON.parse(event.data) as Account
          if (!controller.signal.aborted && update.email === email)
            setAccount(previous => previous?.email === email && previous.version <= update.version ? update : previous)
        }
        ws.onclose = () => {
          if (!controller.signal.aborted) retry = window.setTimeout(() => void connect(), 1800 + Math.random() * 400)
        }
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof APIError && error.status === 401) {
          setAccount(undefined)
          setAccountError('Your session expired. Sign in again.')
        } else {
          retry = window.setTimeout(() => void connect(), 2500)
        }
      }
    }
    void connect()
    return () => {
      controller.abort()
      ws?.close()
      window.clearTimeout(retry)
    }
  }, [email])

  const version = account?.version
  useEffect(() => {
    if (!email) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
    Promise.all([
      api<Prediction[]>('/predictions', { signal }),
      api<LedgerEntry[]>('/wallet/transactions', { signal }),
    ]).then(([positions, entries]) => {
      if (controller.signal.aborted) return
      setPredictions(positions)
      setLedger(entries)
      setAccountError('')
    }).catch(error => {
      if (!controller.signal.aborted) setAccountError(errorText(error))
    })
    return () => controller.abort()
  }, [email, version])

  useEffect(() => {
    if (!email) { setOrders([]); return }
    const controller = new AbortController()
    let timer = 0
    async function refresh() {
      try { const items = await api<typeof orders>('/orders',{signal:controller.signal}); if (!controller.signal.aborted) setOrders(items) }
      catch (err) { if (!controller.signal.aborted) setAccountError(errorText(err)) }
      if (!controller.signal.aborted) timer = window.setTimeout(refresh,3000)
    }
    void refresh()
    return () => {controller.abort(); window.clearTimeout(timer)}
  },[email,orderRefresh])

  async function place(direction: Prediction['direction']) {
    if (busy || !market?.enabled || !live || !validStake || !validTarget || (account && minor > account.balance)) return
    if (!account) {
      location.assign('/register')
      return
    }
    const absoluteExpiry = !desktop && orderMode === 'instant' && expiryMode === 'Time' ? expiry : null
    if (!desktop && orderMode === 'instant' && expiryMode === 'Time' &&
      (!absoluteExpiry || absoluteExpiry * 1000 - (Date.now() + offset.current) < 5000)) {
      setMessage({text:'Choose a later expiry time.',error:true})
      return
    }
    const input = { instrument: market.id, direction, duration: desktop ? Math.min(duration,maxDuration) : duration,
      ...(absoluteExpiry ? {expiry:absoluteExpiry} : {}), stake: minor, ...(orderMode === "instant" ? {} : {mode:orderMode,target:orderTarget}) }
    const payload = JSON.stringify(input)
    if (pending.current?.payload !== payload || pending.current.email !== account.email) {
      pending.current = { payload, key: requestId(), email: account.email }
    }
    setBusy(true)
    setMessage(undefined)
    try {
      if (orderMode !== 'instant') {
        const order = await api<{id:number}>('/orders', {method:'POST',body:JSON.stringify({...input,requestKey:pending.current.key})})
        pending.current = undefined
        refreshOrders(value=>value+1)
        setMessage({text:'Order #'+order.id+' queued. Balance is charged when it opens.'})
        return
      }
      const created = await api<Prediction>('/predictions', {
        method: 'POST', body: JSON.stringify({ ...input, requestKey: pending.current.key }),
      })
      pending.current = undefined
      setPredictions(previous => previous.some(item => item.id === created.id && item.outcome !== 'OPEN')
        ? previous : [created, ...previous.filter(item => item.id !== created.id)])
      setMessage({ text: `Prediction #${created.id} accepted at ${price(created.entry, created.instrument)}.` })
      setTab('trade')
    } catch (error) {
      if (error instanceof APIError && error.status < 500) pending.current = undefined
      setMessage({ text: errorText(error), error: true })
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    try {
      await api<void>('/auth/logout', { method: 'POST', body: '{}' })
      setAccount(undefined)
      setPredictions([])
      setLedger([])
      setMobileScreen('Chart')
      setTab('trade')
      setMessage(undefined)
      pending.current = undefined
    } catch (error) {
      setAccountError(errorText(error))
    }
  }

  async function resetWallet() {
    if (!window.confirm('Reset your virtual balance to 10,000 units?')) return
    setBusy(true)
    try {
      setAccount(await api<Account>('/wallet/reset', { method: 'POST', body: '{}' }))
      setAccountError('')
    } catch (error) {
      setAccountError(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  async function cancelOrder(id:number) {
    try {await api('/orders/'+id,{method:'DELETE',body:'{}'});refreshOrders(v=>v+1)} catch(error){setAccountError(errorText(error))}
  }
  function changeMarket(id:string) {if(id !== pair){setLive(false);setMarketId(id)}}
  const mobilePage = !desktop && tab === 'trade' && mobileScreen !== 'Chart'
  const openCount = predictions.filter(item => item.outcome === 'OPEN').length
  const canSubmit = Boolean(market?.enabled && live && validStake && validTarget && (orderMode !== 'price' || priceDraft?.pair === pair) && !busy && (!account || account.balance >= minor))

  return (
    <div className="trade-screen" ref={screen} data-drawer={Boolean(drawer)}>
      <header className="topbar">
        <Brand/><nav className="mode-tabs" aria-label="Trading mode"><span aria-current="true">Fixed Time</span></nav>
        <div className="account-tools">
          {account ? <>
            <button className="balance" onClick={()=>accountPage('wallet')}><Wallet size={17} /><span><small>{account?.email.endsWith('@guest.invalid') ? 'Demo balance' : 'Wallet balance'}</small><strong>{units(account.balance)}</strong></span></button>
            {desktop && <AccountPicker key={account.email} balance={account.balance}/>}
            <div className="funding-actions header-funding">
              <a className="primary-button" href="/wallet/deposit">Deposit</a>
              <a className="secondary-button" href="/wallet/withdraw">Withdrawal</a>
            </div>
            {desktop && <details className="account-pop"><summary aria-label="Account menu"><UserRound size={19}/></summary><div><a href="/profile">My profile</a><button onClick={e=>{e.currentTarget.closest('details')!.open=false;accountPage('security')}}>Security</button><button onClick={()=>void signOut()}>Sign out</button></div></details>}
          </> : <>
            <button className="secondary-button" onClick={() => location.assign('/login')}>Sign in</button>
            <button className="primary-button" onClick={() => location.assign('/register')}>Create account</button><DemoButton/>
          </>}
        </div>
      </header>

      <main className="desk">
        <h1 className="sr-only">Trading terminal</h1>
        {desktop ? <>
          <nav className="desktop-rail" ref={rail} aria-label="Workspace sections"><Brand/>
            {sections.map(([name,Icon])=><button key={name} aria-pressed={drawer===name} aria-controls="workspace-drawer" onClick={()=>showDrawer(drawer===name?null:name)}><Icon size={21}/>{name}</button>)}
          </nav>
          <aside id="workspace-drawer" className="drawer-slot" aria-label={lastDrawer} inert={!drawer} aria-hidden={!drawer}><div className="drawer-surface">
            <header><h2>{lastDrawer}</h2><button aria-label="Close workspace panel" onClick={closeDrawer}><X size={19}/></button></header>
            <div className="drawer-body">
            {lastDrawer==='Home' && <HomePanel key={email||'visitor'} account={account} trades={account?predictions:[]}/>}
            {lastDrawer==='Trades' && (account ? <TradesPanel section={tradeSection} select={setTradeSection} trades={predictions} orders={orders} cancel={cancelOrder} explore={()=>showDrawer('Market')} offset={offset.current}/> : <><p>Sign in to view your trades and orders.</p><a href="/login">Sign in</a><button onClick={()=>showDrawer('Market')}>Explore assets</button></>)}
            {lastDrawer==='Funded' && <FundedPanel/>}
            {lastDrawer==='Market' && (market ? <MarketPicker key={email||'visitor'} inline owner={email||'visitor'} instrument={market} markets={markets} choose={id=>{changeMarket(id);closeDrawer()}}/> : <p>{marketError || 'Loading markets…'}</p>)}
            {lastDrawer==='Help' && <HelpPanel/>}
            <div ref={setAnalysisHost}/>
            </div></div></aside>
        </> : <nav className="mobile-nav" aria-label="Workspace sections">
          {mobileSections.map(([name, Icon]) => {
            const active = (tab === 'trade' && mobileScreen === name) ||
              (name === 'Home' && (tab === 'wallet' || tab === 'security')) || (name === 'Chart' && tab === 'info')
            return <button type="button" key={name} aria-label={name} aria-current={active ? 'page' : undefined}
              onClick={() => { if (name === 'Trades') setTradeSection('Active'); showMobile(name) }}><Icon size={22} aria-hidden="true"/></button>
          })}
        </nav>}
        {mobilePage && <section className="mobile-screen drawer-body" aria-labelledby="mobile-screen-title">
          <h2 id="mobile-screen-title">{mobileScreen}</h2>
          {mobileScreen === 'Home' && <>
            {account ? <div className="mobile-account nav-card">
              <button className="balance" aria-label="Wallet activity" onClick={() => accountPage('wallet')}>
                <Wallet size={19}/><span><small>{email?.endsWith('@guest.invalid') ? 'Demo balance' : 'Wallet balance'}</small>
                  <strong>{units(account.balance)}</strong></span>
              </button>
              <button aria-label="Account settings" onClick={() => accountPage('security')}><UserRound size={20}/></button>
              <div className="funding-actions">
                <a className="secondary-button" href="/wallet/withdraw">Withdraw</a>
                <a className="primary-button" href="/wallet/deposit">Deposit</a>
              </div>
            </div> : <div className="mobile-account-actions">
              <a className="secondary-button" href="/login">Sign in</a>
              <a className="primary-button" href="/register">Create account</a><DemoButton/>
            </div>}
            <HomePanel key={email || 'visitor'} account={account} trades={account ? predictions : []}/>
          </>}
          {mobileScreen === 'Trades' && (account ?
            <TradesPanel mobile section={tradeSection} select={setTradeSection} trades={predictions} orders={orders}
              cancel={cancelOrder} explore={() => showMobile('Market')} offset={offset.current}/> :
            <><p>Sign in to view your trades and orders.</p><a className="secondary-button" href="/login">Sign in</a></>)}
          {mobileScreen === 'Funded' && <FundedPanel/>}
          {mobileScreen === 'Help' && <HelpPanel/>}
          {mobileScreen === 'Market' && (market ?
            <MarketPicker key={email || 'visitor'} inline owner={email || 'visitor'} instrument={market} markets={markets}
              choose={id => { changeMarket(id); showMobile('Chart') }}/> : <p>{marketError || 'Loading markets…'}</p>)}
        </section>}
        <div className="terminal" hidden={desktop && tab !== 'trade'}
          data-mobile-background={!desktop && (mobilePage || tab !== 'trade')} inert={!desktop && (mobilePage || tab !== 'trade')}>
          <div className="chart-column">
          {!desktop && <header className="mobile-chart-header">
            {account ? <div className="mobile-account-choice"><button className="balance" aria-label="Wallet activity" onClick={()=>accountPage('wallet')}>
              <Wallet size={16}/><small>Demo</small>
              <strong>{units(account.balance)}</strong>
            </button><AccountPicker key={account.email} balance={account.balance}/></div> : <a href="/login">Sign in</a>}
            <a className="primary-button" href="/wallet/deposit">Deposit</a>
          </header>}
          {market ? <Suspense fallback={<p>Loading chart…</p>}><MarketChart key={account?.email ?? "visitor"} accountType={account ? "demo" : undefined} accountId={account?.id} pinOwner={account?.email ?? "visitor"} instrument={market} markets={markets} predictions={account ? predictions : []}
            previewDuration={!desktop && (orderMode !== 'instant' || expiryMode === 'Timer') ? duration : undefined}
            previewExpiry={!desktop && orderMode === 'instant' && expiryMode === 'Time' && expiry !== null ? expiry * 1000 : undefined}
            mobileHistory={desktop ? undefined : account
              ? <><ActiveTradeCards trades={predictions} offset={offset.current}/><button className="text-button" onClick={()=>{setTradeSection('History');showMobile('Trades')}}>Trade history</button></>
              : <p><a href="/login">Sign in</a> to view your recent trades.</p>}
            analysis={desktop ? {host:analysisHost,selected:drawer,select:showDrawer}:undefined} onMarketChange={changeMarket} onStatus={setLive} onClock={onClock} onQuote={onQuote} /></Suspense> :
            <section className="panel market-empty"><p role="status">{marketError || 'Loading markets…'}</p>
              {marketError && <button className="secondary-button" onClick={() => void loadMarkets()}>Retry</button>}
            </section>}
          </div>
          <section className="panel trade-panel" aria-label="Order">
            <div className="ticket-control">
              <button onClick={() => setStake(String(Math.min(1000, Math.max(1, (Number(stake) || 0) - 5))))} aria-label="Decrease amount">−</button>
              <div className="ticket-value">
                <label htmlFor="amount">{desktop ? 'Amount' : 'Investment'} <span>Virtual units</span></label>
                <input id="amount" type="text" inputMode="decimal" value={stake} maxLength={8} onChange={event => setStake(event.target.value)} />
              </div>
              <button onClick={() => setStake(String(Math.min(1000, Math.max(1, (Number(stake) || 0) + 5))))} aria-label="Increase amount">+</button>
            </div>
            {!desktop ? <MobileExpiry duration={duration} expiry={expiry} mode={orderMode==='instant' ? expiryMode : 'Timer'} onMode={setExpiryMode} now={()=>Date.now()+offset.current} pending={orderMode!=='instant'}
              onSelect={(seconds,end)=>{if (end === null) setDuration(seconds); else setExpiry(end)}}/> : <div className="ticket-control">
              <button type="button" disabled={duration === minDuration} onClick={() => setDuration(value => Math.max(minDuration, Math.min(value,maxDuration) - 1))}
                aria-label="Decrease duration">−</button>
              <div className="ticket-value">
                <label htmlFor="duration">Duration <span>Seconds</span></label>
                <input id="duration" value={Math.min(duration,maxDuration)} readOnly />
              </div>
              <button type="button" disabled={duration >= maxDuration} onClick={() => setDuration(value => Math.min(maxDuration, value + 1))}
                aria-label="Increase duration">+</button>
            </div>}
            {account && minor > account.balance && <small className="negative" role="alert">Amount exceeds your wallet balance of {units(account.balance)}.</small>}
            <div className="ticket-options">
              {desktop && <label title="Risk-free trades are unavailable">Risk-free <input type="checkbox" role="switch" disabled /></label>}
              <label>Order <input type="checkbox" role="switch" checked={orderMode!=='instant'} onChange={e=>{setOrderMode(e.target.checked ? 'price' : 'instant'); setPriceDraft(undefined); setTimeDraft('')}} /></label>
              {orderMode !== 'instant' && <div className="trigger-editor">
                <div role="group" aria-label="Order trigger" className="trigger-tabs" data-mode={orderMode}>
                  <button type="button" aria-pressed={orderMode === 'price'} onClick={() => selectMode('price')}>By price</button>
                  <button type="button" aria-pressed={orderMode === 'time'} onClick={() => selectMode('time')}>By time</button>
                </div>
                <div className="trigger-field">
                  <label htmlFor="order-target">{orderMode === 'time' ? 'Opening time · ' + Intl.DateTimeFormat().resolvedOptions().timeZone : 'Opening price'}</label>
                  <input id="order-target" ref={targetInput} type={orderMode === 'time' ? 'datetime-local' : 'number'}
                    step={orderMode === 'time' ? 1 : '0.00001'} value={targetText}
                    onChange={event => orderMode === 'time' ? setTimeDraft(event.target.value) : pair && setPriceDraft({pair, value: event.target.value})} />
                  <button type="button" aria-label="Reset to current value" onClick={resetTarget}>×</button>
                </div>
                {orderMode === 'time' && !validTarget && <small>Choose a future opening time.</small>}
              </div>}
            </div>
            {!desktop && market && <div className="mobile-ticket-pair">
              <button type="button" aria-label={`Choose pair, ${market.name}`} onClick={()=>showMobile('Market')}>
                <span>{market.name}</span><strong>{market.payoutBps / 100}%</strong><ChevronDown size={13}/>
              </button>
              <button type="button" aria-label="Pair information" onClick={()=>setTab('info')}><Info size={15}/></button>
            </div>}
            <div className="trade-directions">
              <button className="direction up" disabled={!canSubmit} onClick={() => void place('UP')}><ArrowUpRight size={20} /> {desktop ? 'Order: Up' : 'Up'}</button>
              <button className="direction down" disabled={!canSubmit} onClick={() => void place('DOWN')}><ArrowDownRight size={20} /> {desktop ? 'Order: Down' : 'Down'}</button>
            </div>
            <div className="ticket-estimate"><div className="quote"><span>{desktop ? 'Potential profit' : 'Payout'}</span><strong className="positive">{desktop ? '+' + units(possibleProfit) : units(validStake && market ? minor + possibleProfit : 0)}</strong></div>
            {desktop && <div className="quote fee"><span>Payout rate</span><span>{market ? (market.payoutBps / 100) + '%' : '—'}</span></div>}</div>
            {desktop && account && <RecentTrades predictions={predictions} onViewAll={() => {
              showDrawer('Trades');setTradeSection('History')
            }} />}
            <div className="trade-help" role="status" hidden={canSubmit && Boolean(account)}><CircleHelp size={15} />
              <span>{busy ? 'Submitting prediction…' : !market?.enabled ? 'This market is unavailable.' : !live ? 'Waiting for live prices.' :
                !validStake ? 'Enter an amount between 1 and 1,000 units.' : account && account.balance < minor ? 'Insufficient virtual balance.' :
                !account ? 'Create a demo account to place a prediction.' : ''}</span>
            </div>
            {message && <p className={message.error ? 'negative notice' : 'positive notice'} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
          </section>
        </div>

        {accountError && <p role="alert" className="negative">{accountError}</p>}
        <section className="panel history-panel" hidden={tab === 'trade'}>
          {!desktop && tab !== 'trade' && <button className="mobile-back secondary-button"
            onClick={() => showMobile(mobileScreen)}>
            <ChevronLeft size={18}/> Back to {mobileScreen}
          </button>}
          {desktop && <button className="secondary-button" onClick={()=>setTab('trade')}>Back to chart</button>}
          <h2>{{trade: '', info: 'Pair information', positions: 'Trades', wallet: 'Wallet activity', security: 'Security'}[tab]}</h2>
          {tab === 'info' ? <div className="pair-detail"><h3>{market?.name || 'Loading market…'}</h3>
            <p>Synthetic OTC prices update every second. Up predicts a higher expiry price and Down predicts a lower one.</p>
            <p>Payout rate · {market ? market.payoutBps / 100 + '%' : '—'}</p>
            <p>Available expiries · {minDuration}–{desktop ? maxDuration : 14400} seconds</p>
          </div> : !account ? <div className="empty-state"><Activity size={23} /><p>Sign in to view your demo account activity.</p></div> :
            tab === 'positions' ? <>{orders.length>0 && <section><h3>Conditional orders</h3>{orders.map(order=><p key={order.id}>#{order.id} · {order.instrument} · {order.mode==='time'?new Date(order.target*1000).toLocaleString():price(order.target,order.instrument)} · {order.status} {order.reason} {order.tradeId && '· Trade #'+order.tradeId} {order.status==='Pending' && <button className="secondary-button" onClick={async()=>{try{await api('/orders/'+order.id,{method:'DELETE'});refreshOrders(v=>v+1)}catch(e){setAccountError(errorText(e))}}}>Cancel order</button>}</p>)}</section>}<Positions predictions={predictions} offset={offset} /></> :
            tab === 'wallet' ? <>
              <div className="wallet-actions">
                <div className="funding-actions">
                  <a className="primary-button" href="/wallet/deposit">Deposit</a>
                  <a className="secondary-button" href="/wallet/withdraw">Withdrawal</a>
                </div>
                <button className="secondary-button" disabled={busy || openCount > 0 || account.balance === 1_000_000}
                  onClick={() => void resetWallet()}>Reset demo balance</button>
                <small>Available once per hour after all predictions settle.</small>
              </div>
              <WalletHistory ledger={ledger} />
            </> :
            tab === 'security' && <><AccountSessions />
              {!desktop && <div className="mobile-account-actions">
                <a className="secondary-button" href="/profile">My profile</a>
                <button type="button" className="secondary-button" onClick={() => void signOut()}>Sign out</button>
              </div>}
            </>}
        </section>

      </main>
    </div>
  )
}

const settledLabels = { WIN: 'Won', LOSS: 'Lost', REFUND: 'Refunded', SOLD: 'Sold early' }

function RecentTrades({ predictions, onViewAll }: { predictions: Prediction[]; onViewAll: () => void }) {
  return <section className="recent-trades" aria-labelledby="recent-trades-title">
    <header>
      <h3 id="recent-trades-title">Recent trades</h3>
      {!!predictions.length && <button className="text-button" type="button" onClick={onViewAll}>View all</button>}
    </header>
    {predictions.length ? <ul>{predictions.map(trade => {
      const net = trade.credit - trade.stake
      return <li key={trade.id}>
        <span><strong>{trade.instrument} <span className="record-account-badge">{trade.accountType.toUpperCase()}</span></strong><small>{trade.direction === 'UP' ? 'Up' : 'Down'} · {units(trade.stake)}</small></span>
        <span className="recent-trade-result">
          <span className={'outcome ' + trade.outcome.toLowerCase()}>
            {trade.outcome === 'OPEN' ? 'Open' : settledLabels[trade.outcome]}
          </span>
          {trade.outcome !== 'OPEN' && <small className={net > 0 ? 'positive' : net < 0 ? 'negative' : ''}>
            {net > 0 ? '+' : ''}{units(net)}
          </small>}
        </span>
      </li>
    })}</ul> : <p>No trades yet.</p>}
  </section>
}

function Positions({ predictions, offset }: { predictions: Prediction[]; offset: { current: number } }) {
  const [clock, setClock] = useState(Date.now())
  const hasOpen = predictions.some(item => item.outcome === 'OPEN')
  useEffect(() => {
    if (!hasOpen) return
    const update = () => setClock(Date.now() + offset.current)
    update()
    const timer = window.setInterval(update, 250)
    return () => window.clearInterval(timer)
  }, [hasOpen, offset])
  if (!predictions.length) return <div className="empty-state"><Activity size={23} /><p>Your predictions will appear here.</p></div>
  return <div className="table-scroll"><table>
    <thead><tr><th>Market</th><th>Direction</th><th>Amount</th><th>Entry</th><th>Exit</th><th>Status</th><th>Credit</th></tr></thead>
    <tbody>{predictions.map(item => {
      const seconds = Math.max(0, Math.ceil((Date.parse(item.expiresAt) - clock) / 1000))
      return <tr key={item.id}>
        <td>{item.instrument} <span className="record-account-badge">{item.accountType.toUpperCase()}</span></td><td className={item.direction === 'UP' ? 'positive' : 'negative'}>{item.direction === 'UP' ? 'Up' : 'Down'}</td>
        <td>{units(item.stake)}</td><td>{price(item.entry, item.instrument)}</td><td>{item.exit === null ? '—' : price(item.exit, item.instrument)}</td>
        <td><span className={'outcome ' + item.outcome.toLowerCase()}>{item.outcome === 'OPEN' ? (seconds ? seconds + 's left' : 'Settling') :
          settledLabels[item.outcome]}</span></td>
        <td>{item.outcome === 'OPEN' ? '—' : units(item.credit)}</td>
      </tr>
    })}</tbody>
  </table></div>
}

function WalletHistory({ ledger }: { ledger: LedgerEntry[] }) {
  if (!ledger.length) return <div className="empty-state"><Wallet size={22} /><p>No wallet entries yet.</p></div>
  const labels: Record<string, string> = { OPENING: 'Opening balance', STAKE: 'Trade amount', SOLD: 'Early sale credit', ADMIN_CREDIT: 'Admin wallet credit', WIN: 'Win credit', LOSS: 'Loss settled', REFUND: 'Amount refunded', RESET: 'Demo balance reset' }
  return <div className="table-scroll"><table>
    <thead><tr><th>Event</th><th>Amount</th><th>Balance after entry</th><th>Time</th></tr></thead>
    <tbody>{ledger.map(entry => <tr key={entry.version}><td>{labels[entry.kind] || entry.kind}</td>
      <td className={entry.delta > 0 ? 'positive' : entry.delta < 0 ? 'negative' : ''}>{entry.delta > 0 ? '+' : ''}{units(entry.delta)}</td>
      <td>{units(entry.balance)}</td><td>{new Date(entry.at).toLocaleString()}</td></tr>)}</tbody>
  </table></div>
}

const path = location.pathname
const pages: Record<string, [string, React.ReactNode]> = {
  '/': ['Currency trading', <Landing/>],
  '/chart-demo': ['Chart demo', <ChartDemo/>],
  '/trade': ['Trading terminal', <TradingWorkspace/>],
  '/login': ['Sign in', <AuthPage register={false}/>],
  '/register': ['Create account', <AuthPage register/>],
  '/profile': ['My profile', <Profile/>],
  '/admin': ['Administration', <AdminPage/>],
  '/admin/login': ['Administrator sign-in', <AuthPage register={false} admin/>],
  '/wallet/deposit': ['Deposit', <FundingPage mode="deposit"/>],
  '/wallet/withdraw': ['Withdrawal', <FundingPage mode="withdraw"/>],
}
const [title,page] = pages[path] ?? ['Page unavailable', <a href="/">Return home</a>]
document.title = title + ' · oxtobroker'
createRoot(document.getElementById('root')!).render(<Suspense fallback={<p>Loading chart…</p>}>{page}</Suspense>)
