import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const base = process.env.SIMULATOR_TEST_URL || 'http://127.0.0.1:3000'

async function request(path, { method = 'GET', body, cookie } = {}) {
  const response = await fetch(base + '/api/v1' + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
  })
  return {
    status: response.status,
    value: response.status === 204 ? undefined : await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  }
}

async function register() {
  const email = 'smoke-' + crypto.randomUUID() + '@example.com'
  const password = 'demo-' + crypto.randomUUID()
  const response = await request('/auth/register', { method: 'POST', body: {
    name: "Smoke tester", email, password,
  } })
  assert.equal(response.status, 201)
  assert.equal(response.value.balance, 1_000_000)
  assert.ok(response.cookie)
  return { email, password, cookie: response.cookie }
}

const user = await register()
const foreign = await register()
const submit = body => request('/predictions', { ...user, method: 'POST', body })
const predictions = async () => (await request('/predictions', user)).value
const market = 'EURUSD-OTC'
assert.deepEqual((await request('/wallet', user)).value, { balance: 1_000_000, version: 1, unit: 'virtual' })
const login = account => request('/auth/login', { method: 'POST', body: { email: account.email, password: account.password } })
const secondary = await login(user)
assert.equal(secondary.status, 200)
const sessions = await request('/auth/sessions', user)
assert.equal(sessions.status, 200)
assert.equal(sessions.value.filter(item => item.current).length, 1)
const sid = sessions.value.find(item => !item.current).id
assert.equal((await request('/auth/sessions/' + sid, { ...foreign, method: 'DELETE', body: {} })).status, 404)
assert.equal((await request('/auth/sessions/' + sid, { ...user, method: 'DELETE', body: {} })).status, 204)
assert.equal((await request('/me', secondary)).status, 401)
const historyPath = '/instruments/' + market + '/candles'
const instruments = await request('/instruments')
assert.equal(instruments.status, 200)
assert.equal(instruments.value.length, 41)
assert.equal(new Set(instruments.value.map(item => item.id)).size, 41)
for (const id of ['EURUSD-OTC', 'USDJPY-OTC', 'USDINR-OTC', 'USDIDR-OTC']) {
  assert.ok(instruments.value.some(item => item.id === id), 'missing market ' + id)
}
assert.ok(instruments.value.every(item => item.source === 'synthetic_otc' && ['otc-v1', 'otc-v2'].includes(item.modelVersion)))

const candles = await request(historyPath + '?interval=15')
assert.equal(candles.status, 200)
const completed = candles.value.candles.at(-2)
const raw = await request(historyPath + '?interval=1&before=' + (completed.time + 15))
assert.equal(raw.status, 200)
const seconds = raw.value.candles.slice(-15).map(item => item.close)
assert.deepEqual(completed, {
  time: completed.time, open: seconds[0], close: seconds.at(-1), high: Math.max(...seconds), low: Math.min(...seconds),
})
assert.equal((await request('/instruments/EURUSD/candles')).status, 200)

const input = { instrument: market, direction: 'UP', stake: 100_000, duration: 15 }
const key = crypto.randomUUID()
const duplicate = await Promise.all([submit({ ...input, requestKey: key }), submit({ ...input, requestKey: key })])
assert.deepEqual(duplicate.map(item => item.status).sort(), [200, 201])
assert.equal(duplicate[0].value.id, duplicate[1].value.id)
const detail = '/predictions/' + duplicate[0].value.id
assert.equal((await request(detail, user)).value.id, duplicate[0].value.id)
assert.equal((await request(detail, foreign)).status, 404)
assert.equal((await submit({ ...input, requestKey: key, direction: 'DOWN' })).status, 409)

const concurrent = await Promise.all(Array.from({ length: 11 }, () => submit({ ...input, requestKey: crypto.randomUUID() })))
assert.equal(concurrent.filter(item => item.status === 201).length, 9)
assert.equal(concurrent.filter(item => item.status === 409).length, 2)
assert.equal((await request('/me', user)).value.balance, 0)
assert.deepEqual((await request('/predictions', foreign)).value, [])
assert.equal((await request('/admin/audit', user)).status, 403)
assert.equal((await request('/wallet/reset', { ...user, method: 'POST', body: {} })).status, 409)

if (process.env.SIMULATOR_ROLE_COMMAND) {
  execFileSync(process.env.SIMULATOR_ROLE_COMMAND, [foreign.email, 'admin'])
  const policy = { enabled: false, payoutBps: 7000 }
  const changed = await request('/admin/instruments/' + market, { ...foreign, method: 'PUT', body: policy })
  assert.equal(changed.status, 200)
  assert.equal(changed.value.source, 'synthetic_otc')
  assert.equal((await request('/admin/audit', foreign)).value[0].newPayoutBps, 7000)
  assert.equal((await request('/predictions', { ...foreign, method: 'POST', body: { ...input, requestKey: crypto.randomUUID() } })).status, 409)
  assert.equal((await request('/admin/instruments/' + market, { ...foreign, method: 'PUT', body: {
    enabled: true, payoutBps: 8000,
  } })).status, 200)
}

const deadline = Date.now() + 22000
let results
do {
  results = await predictions()
  if (results.length === 10 && results.every(item => item.outcome !== 'OPEN')) break
  await delay(250)
} while (Date.now() < deadline)
assert.equal(results.length, 10)
const tickHistory = await request(historyPath + '?interval=1')
assert.equal(tickHistory.status, 200)
const bySecond = new Map(tickHistory.value.candles.map(item => [item.time, item.close]))
const credits = results.map(item => {
  assert.equal(item.payoutBps, 8000)
  assert.equal(item.entry, bySecond.get(item.entrySecond))
  assert.equal(item.exit, bySecond.get(item.exitSecond))
  const expected = item.exit === item.entry ? 100_000 : item.exit > item.entry ? 180_000 : 0
  assert.equal(item.credit, expected)
  return expected
})
const balance = (await request('/me', user)).value.balance
assert.equal(balance, credits.reduce((sum, credit) => sum + credit, 0))
const ledger = (await request('/wallet/transactions', user)).value
assert.equal(ledger.length, 21)
assert.equal(ledger.reduce((sum, entry) => sum + entry.delta, 0), balance)
const reset = await request('/wallet/reset', { ...user, method: 'POST', body: {} })
assert.equal(reset.status, 200)
assert.equal(reset.value.balance, 1_000_000)
assert.equal((await request('/wallet/reset', { ...user, method: 'POST', body: {} })).status, balance === 1_000_000 ? 200 : 409)
if (process.env.SIMULATOR_ROLE_COMMAND) {
  assert.equal((await request('/admin/overview', user)).status, 403)
  const insights = await request('/admin/overview', foreign)
  assert.equal(insights.status, 200)
  assert.equal(insights.value.daily.length, 7)
  assert.ok(insights.value.volume24h >= 0 && insights.value.socketCapacity > 0)
  assert.equal((await request('/admin/exposure', user)).status, 403)
  const exposure = await request('/admin/exposure', foreign)
  assert.equal(exposure.status, 200)
  assert.ok(Array.isArray(exposure.value.markets) && Array.isArray(exposure.value.largest) && Array.isArray(exposure.value.leaders))
  const customer = (await request('/admin/customers', foreign)).value.customers.find(item => item.email === user.email)
  assert.equal(customer.reconciled, true)
  const path = '/admin/customers/' + customer.id + '/restrictions'
  const change = (as, suspended) => request(path, { ...as, method: 'POST', body: { suspended, reason: 'Operations smoke check' } })
  assert.equal((await change(user, true)).status, 403)
  assert.equal((await change(foreign, true)).status, 204)
  assert.equal((await request('/me', user)).status, 401)
  assert.equal((await login(user)).status, 403)
  assert.equal((await change(foreign, false)).status, 204)
  assert.equal((await request('/me', user)).status, 401)
  assert.equal((await request('/admin/customer-audit', foreign)).value[0].suspended, false)
  const renewed = await login(user)
  assert.equal(renewed.status, 200)
  user.cookie = renewed.cookie
}
assert.equal((await request('/auth/logout', { ...user, method: 'POST', body: {} })).status, 204)
assert.equal((await request('/me', user)).status, 401)
console.log('API smoke passed: OTC market metadata and candle aggregation, account isolation, authorization, 12 concurrent debits, idempotency, entry and expiry price reconciliation, wallet reset, and logout.')
