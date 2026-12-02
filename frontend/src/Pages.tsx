import logo from './assets/oxtobroker.svg?no-inline'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, ChartCandlestick, Eye, EyeOff, Fingerprint, PanelsTopLeft, ShieldCheck, Wallet } from 'lucide-react'
import { api, APIError, errorText, price, units, type Account, type Candle, type Instrument } from './api'
import { AccountSessions } from './Operations'

export function Brand() {
  return <a href="/" className="brand" aria-label="oxtobroker home"><img src={logo} width="36" height="36" alt=""/>oxtobroker</a>
}

function Header() {
  return <header className="site-head"><Brand/><nav aria-label="Main navigation"><a href="/login">Sign in</a><a className="primary-button" href="/register">Create account <ArrowUpRight size={15}/></a></nav></header>
}

export function DemoButton() {
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  async function start() {
    setBusy(true)
    try {
      await api('/auth/demo',{method:'POST',body:'{}'})
      location.assign('/trade')
    } catch (failure) { setError(errorText(failure)); setBusy(false) }
  }
  return <div className="demo-action"><button className="primary-button" disabled={busy} onClick={start}>{busy ? 'Opening terminal…' : 'Try demo now'} <ArrowRight size={17}/></button>{error && <p role="alert">{error}</p>}</div>
}

function MarketPreview() {
  const [candles,setCandles] = useState<Candle[]>([])
  const [error,setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const refresh = () => api<{candles:Candle[]}>('/instruments/EURUSD-OTC/candles?interval=60',{signal:controller.signal})
      .then(data => {setCandles(data.candles.slice(-44)); setError('')}).catch(e => {if (!controller.signal.aborted) setError(errorText(e))})
    void refresh()
    const id = setInterval(refresh,60000)
    return () => {controller.abort();clearInterval(id)}
  },[])
  const low = Math.min(...candles.map(c=>c.low)), high = Math.max(...candles.map(c=>c.high))
  const scale = (v:number) => (v-low)/Math.max(1,high-low)*84+8
  return <section className="preview" aria-label="EUR/USD market preview"><div className="preview-title"><ChartCandlestick size={18}/> Market preview <span>OTC</span></div>
    <div className="pair-label">EUR / USD</div><strong className="preview-price">{candles.length ? price(candles[candles.length-1].close,'EURUSD') : '—'}</strong>
    <div className="mini-plot" aria-hidden="true">{candles.map(c=><div className={c.close>=c.open?'stick rising':'stick falling'} key={c.time}>
      <i style={{bottom:scale(c.low)+'%',height:Math.max(.5,scale(c.high)-scale(c.low))+'%'}}/>
      <b style={{bottom:scale(Math.min(c.open,c.close))+'%',height:Math.max(1,Math.abs(scale(c.close)-scale(c.open)))+'%'}}/>
    </div>)}</div>
    <div className="preview-foot"><span>{error || 'Synthetic price feed'}</span><span>1 min candles</span></div>
  </section>
}

export function Landing() {
  const [markets,setMarkets] = useState<Instrument[]>([])
  const [error,setError] = useState('')
  useEffect(()=>{api<Instrument[]>('/instruments').then(setMarkets).catch(e=>setError(errorText(e)))},[])
  return <><Header/><main className="landing"><div className="hero"><div><div className="eyebrow"><i/> OTC trading terminal</div>
    <h1>Trade currency<br/>pairs in <em>real time.</em></h1><p>Follow streaming candles, choose a direction, and track each result. Start with 10,000 virtual units in your own practice wallet.</p>
    <div className="hero-actions"><DemoButton/><a className="quiet-link" href="/register">Create an account <ArrowUpRight size={16}/></a></div>
    </div><MarketPreview/></div><section className="markets-section"><div className="section-head"><h2>Currency markets</h2><span>Synthetic OTC</span></div>
    {error && <p role="alert">{error}</p>}<div className="markets-grid">{markets.map(m=><a className="market-card" key={m.id} href={'/trade?pair='+m.id}><span className="coin">{m.name.slice(0,1)}</span><span><strong>{m.name}</strong><small>{m.enabled?'Available':'Paused'}</small></span><ArrowUpRight size={16}/></a>)}</div></section></main></>
}

export function AuthPage({register, admin = false}:{register:boolean; admin?:boolean}) {
  const [visible,setVisible]=useState(false), [busy,setBusy]=useState(false), [error,setError]=useState('')
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields=new FormData(e.currentTarget)
    setBusy(true); setError('')
    try {
      await api(admin ? '/admin/login' : '/auth/'+(register?'register':'login'),{method:'POST',body:JSON.stringify({...(register ? {name:fields.get('name')} : {}),email:fields.get('email'),password:fields.get('password')})})
      const next = new URLSearchParams(location.search).get('next')
      const target = next === 'admin' ? '/admin' : next === 'deposit' ? '/wallet/deposit' : next === 'withdraw' ? '/wallet/withdraw' : '/trade'
      location.assign(admin ? '/admin' : register ? '/trade' : target)
    } catch(failure){setError(errorText(failure));setBusy(false)}
  }
  return <>{admin ? <header className="site-head"><Brand/><a className="secondary-button" href="/login">Customer sign-in</a></header> : <Header/>}<main className={admin ? "admin-auth" : "auth-layout"}>{!admin && <aside className="auth-aside"><div className="eyebrow"><i/> Practice workspace</div><h2>Your markets.<br/><em>Your terminal.</em></h2><p>Keep your predictions, wallet history, and active sessions together in one account.</p><MarketPreview/></aside>}
    <section className="form-card">{!admin && <nav className="switcher"><a aria-current={!register?'page':undefined} href="/login">Sign in</a><a aria-current={register?'page':undefined} href="/register">Sign up</a></nav>}
    <h1>{admin ? 'Administrator sign-in' : register ? 'Create an account' : 'Welcome back'}</h1><p>{admin ? 'Enter your administrator email and password.' : register ? 'Start a fresh wallet with 10,000 virtual units.' : 'Sign in to return to your trading workspace.'}</p>
    <form onSubmit={submit}>{register && <label>Full name<input name="name" autoComplete="name" required maxLength={100}/></label>}<label>Email address<input type="email" required name="email" autoComplete="email" maxLength={254} placeholder="you@example.com"/></label>
    <label htmlFor="password">Password</label><div className="password"><input id="password" name="password" type={visible?'text':'password'} autoComplete={register?'new-password':'current-password'} minLength={register?6:undefined} maxLength={128} required aria-describedby={register?'password-help':undefined}/>
    <button type="button" aria-label={visible?'Hide password':'Show password'} onClick={()=>setVisible(!visible)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button></div>
    {register && <small id="password-help">Use at least 6 characters.</small>}{error && <p className="negative" role="alert">{error}</p>}
    <button className="primary-button" disabled={busy}>{busy?'Working…':register?'Create account':'Sign in'}<ArrowRight size={16}/></button></form></section></main></>
}

export function Profile() {
  const [account,setAccount]=useState<Account>(),[error,setError]=useState('')
  useEffect(()=>{api<Account>('/me').then(user => { if (user.role === 'admin') location.replace('/admin'); else setAccount(user) }).catch(e=>{if(e instanceof APIError && e.status===401)location.replace('/login');else setError(errorText(e))})},[])
  const guest=account?.email.endsWith('@guest.invalid')
  return <><header className="site-head"><Brand/><a className="secondary-button" href="/trade"><PanelsTopLeft size={15}/> Trading terminal</a></header>
    <main className="profile"><div className="eyebrow"><Fingerprint size={17}/> Account workspace</div><h1>My profile</h1>{error && <p role="alert">{error}</p>}{account ? <>
    <div className="profile-cards"><section><ShieldCheck/><h2>Account details</h2><strong>{guest?'Guest trader':account.email}</strong><p>{guest?'This practice account is tied to your browser session.':account.role==='admin'?'Administrator':'Registered trader'}</p>
    {guest && <div className="guest-account-actions">
      <a className="secondary-button" href="/login">Sign in</a>
      <a className="primary-button" href="/register">Sign up <ArrowUpRight size={15}/></a>
    </div>}</section>
    <section><Wallet/><h2>{account?.email.endsWith('@guest.invalid') ? 'Demo balance' : 'Wallet balance'}</h2><strong>{units(account.balance)}</strong><p>Virtual units</p></section></div><AccountSessions/>
    <nav className="profile-funding" aria-label="Wallet funding">
      <a className="primary-button" href="/wallet/deposit">Deposit</a>
      <a className="secondary-button" href="/wallet/withdraw">Withdrawal</a>
    </nav>
    {!guest && account.role === 'user' && <CloseAccount />}
    {account.role === 'admin' && <a className="secondary-button logout" href="/admin">Administration</a>}
    <button className="secondary-button logout" onClick={async()=>{try{await api('/auth/logout',{method:'POST',body:'{}'});location.assign('/')}catch(e){setError(errorText(e))}}}>Sign out</button></> : !error && <p>Loading account…</p>}</main></>
}

function CloseAccount() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function close(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = new FormData(event.currentTarget).get('password')
    setBusy(true)
    setError('')
    try {
      await api('/me', { method: 'DELETE', body: JSON.stringify({ password }) })
      location.replace('/')
    } catch (failure) {
      setError(errorText(failure))
      setBusy(false)
    }
  }

  return <section className="close-account">
    <button className="secondary-button negative" onClick={() => dialog.current?.showModal()}>Delete my account</button>
    <dialog ref={dialog} className="form-card" aria-labelledby="delete-account-heading" onCancel={event => {
      if (busy) event.preventDefault()
    }} onClose={() => {
      dialog.current?.querySelector('form')?.reset()
      setError('')
    }}>
      <h2 id="delete-account-heading">Delete my account</h2>
      <p>This permanently closes your account and signs you out on all devices. Staff can still see your wallet and trade history.</p>
      <form onSubmit={close}>
        <label>Current password <input name="password" type="password" autoComplete="current-password" required maxLength={128} /></label>
        {error && <p className="negative" role="alert">{error}</p>}
        <button className="primary-button" disabled={busy}>Confirm deletion</button>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
      </form>
    </dialog>
  </section>
}
