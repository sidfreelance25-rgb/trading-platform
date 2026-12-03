import { useEffect, useState } from 'react'
import { api, errorText } from './api'

type Session = { id: string; expiresAt: string; current: boolean }

export function AccountSessions() {
  const [sessions, setSessions] = useState<Session[]>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void api<Session[]>('/auth/sessions', { signal: controller.signal }).then(setSessions).catch(failure => {
      if (!controller.signal.aborted) setError(errorText(failure))
    })
    return () => controller.abort()
  }, [])

  async function revoke(id: string) {
    setPending(true)
    setError('')
    try {
      await api<void>('/auth/sessions/' + id, { method: 'DELETE', body: '{}' })
      setSessions(items => items?.filter(item => item.id !== id))
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setPending(false)
    }
  }

  return <section className="admin-panel">
    <h2>Signed-in sessions</h2>
    {error && <p role="alert" className="negative">{error}</p>}
    {sessions ? <ul>{sessions.map(item => <li key={item.id}>
      {item.current ? 'Current session' : 'Other session'} · expires {new Date(item.expiresAt).toLocaleString()}
      {' '}{!item.current && <button type="button" className="secondary-button" disabled={pending} onClick={() => void revoke(item.id)}>Revoke session</button>}
    </li>)}</ul> : !error && <p>Loading sessions…</p>}
  </section>
}
