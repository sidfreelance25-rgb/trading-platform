import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

const executable = process.argv[2]
assert.ok(executable, 'Pass a built server binary and use a dedicated DATABASE_URL.')
assert.ok(process.env.DATABASE_URL, 'DATABASE_URL must point to a dedicated test database.')
const address = '127.0.0.1:' + (process.env.SIMULATOR_RECOVERY_PORT || 3011)
const base = 'http://' + address
let server

async function start() {
  server = spawn(executable, [], {
    env: { ...process.env, HTTP_ADDR: address, STATIC_DIR: '', METRICS_ADDR: '', SECURE_COOKIES: '0' },
    stdio: 'inherit',
  })
  for (let i = 0; i < 40; i++) {
    const ready = await fetch(base + '/readyz').then(response => response.ok).catch(() => false)
    if (ready) return
    await delay(100)
  }
  throw new Error('Recovery test server failed to start.')
}

async function stop(signal) {
  if (server && server.exitCode === null && server.signalCode === null && server.pid) {
    const exit = once(server, 'exit')
    server.kill(signal)
    await exit
  }
}

try {
  await start()
  const signup = await fetch(base + '/api/v1/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Recovery tester', email: 'restart-' + crypto.randomUUID() + '@example.com', password: 'demo-' + crypto.randomUUID() }),
  })
  assert.equal(signup.status, 201)
  const cookie = signup.headers.get('set-cookie').split(';')[0]
  const accepted = await fetch(base + '/api/v1/predictions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ instrument: 'USDJPY-OTC', direction: 'DOWN', stake: 5000, duration: 15, requestKey: crypto.randomUUID() }),
  })
  assert.equal(accepted.status, 201)
  const open = await accepted.json()
  await stop('SIGKILL')
  await delay(Math.max(0, Date.parse(open.expiresAt) - Date.now()) + 400)
  await start()

  const list = async () => (await fetch(base + '/api/v1/predictions', { headers: { Cookie: cookie } })).json()
  let [settled] = await list()
  for (let i = 0; settled.outcome === 'OPEN' && i < 25; i++) {
    await delay(100)
    const current = await list()
    settled = current[0]
  }
  assert.equal(settled.id, open.id)
  assert.notEqual(settled.outcome, 'OPEN')
  assert.equal(settled.exitSecond, Math.floor(Date.parse(open.expiresAt) / 1000))
  await delay(600)
  const ledger = await (await fetch(base + '/api/v1/wallet/transactions', { headers: { Cookie: cookie } })).json()
  assert.equal(ledger.length, 3)
  assert.equal(ledger[0].balance, 1_000_000 - open.stake + settled.credit)
  console.log('Crash recovery passed: an expired prediction settled once using the original expiry tick.')
} finally {
  await stop('SIGTERM')
}
