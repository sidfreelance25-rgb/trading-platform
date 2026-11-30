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
  const response = await request('/auth/register', { method: 'POST', body: {
    email, password: 'demo-' + crypto.randomUUID(),
  } })
  assert.equal(response.status, 201)
  assert.equal(response.value.balance, 1_000_000)
  assert.ok(response.cookie)
  return { email, cookie: response.cookie }
}

const user = await register()
const foreign = await register()
const submit = body => request('/predictions', { ...user, method: 'POST', body })
const predictions = async () => (await request('/predictions', user)).value
const input = { instrument: 'EURUSD', direction: 'UP', stake: 100_000, duration: 15 }
const key = crypto.randomUUID()
const duplicate = await Promise.all([submit({ ...input, requestKey: key }), submit({ ...input, requestKey: key })])
assert.deepEqual(duplicate.map(item => item.status).sort(), [200, 201])
assert.equal(duplicate[0].value.id, duplicate[1].value.id)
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
  assert.equal((await request('/admin/instruments/EURUSD', { ...foreign, method: 'PUT', body: policy })).status, 200)
  assert.equal((await request('/admin/audit', foreign)).value[0].newPayoutBps, 7000)
  assert.equal((await request('/predictions', { ...foreign, method: 'POST', body: { ...input, requestKey: crypto.randomUUID() } })).status, 409)
  assert.equal((await request('/admin/instruments/EURUSD', { ...foreign, method: 'PUT', body: {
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
const credits = results.map(item => {
  assert.equal(item.payoutBps, 8000)
  assert.notEqual(item.exit, null)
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
assert.equal((await request('/auth/logout', { ...user, method: 'POST', body: {} })).status, 204)
assert.equal((await request('/me', user)).status, 401)
console.log('API smoke passed: 12 concurrent debits, idempotency, account isolation, authorization, expiry pricing, ledger reconciliation, reset, and logout.')
