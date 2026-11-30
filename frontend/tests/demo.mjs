import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
})
const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
const runtimeErrors = []
page.on('pageerror', error => runtimeErrors.push(error.message))
page.setDefaultTimeout(10000)
const base = process.env.SIMULATOR_TEST_URL || 'http://127.0.0.1:3000'
const email = 'browser-' + crypto.randomUUID() + '@example.com'
const password = 'demo-' + crypto.randomUUID()
let skipQuote = false
await page.routeWebSocket(/\/ws\/market\/GBPUSD-OTC\?interval=15$/, client => {
  const upstream = client.connectToServer()
  upstream.onMessage(message => {
    if (skipQuote) {
      skipQuote = false
      return
    }
    client.send(message)
  })
})

try {
  await page.goto(base)
  await page.getByRole('button', { name: 'Try demo now' }).click()
  await page.getByText('Demo balance', { exact: true }).waitFor()
  const guest = await (await page.request.get(base + '/api/v1/me')).json()
  assert.equal(guest.balance, 1_000_000)
  assert.ok(guest.email.endsWith('@guest.invalid'))
  await page.reload()
  await page.getByRole('link', { name: 'My profile' }).click()
  await page.getByText('Guest trader').waitFor()
  await page.getByRole('link', { name: 'Trading terminal' }).click()
  await page.getByText('Live', { exact: true }).waitFor()
  assert.ok(await page.locator('.chart-canvas canvas').count())
  await page.getByLabel('Market', { exact: true }).selectOption('GBPUSD-OTC')
  await page.getByText('Live', { exact: true }).waitFor()
  await page.locator('.chart-symbol').getByText('Synthetic OTC', { exact: true }).waitFor()
  await page.getByRole('combobox', { name: 'Candle interval' }).selectOption('15')
  await page.getByText('Live', { exact: true }).waitFor()
  await page.getByRole('combobox', { name: 'Chart style' }).selectOption('line')
  const [history] = await Promise.all([
    page.waitForResponse(response => response.url().includes('GBPUSD-OTC/candles?before=') && response.url().endsWith('interval=15') && response.ok()),
    page.getByRole('button', { name: 'Load earlier' }).click(),
  ])
  assert.equal((await history.json()).candles.length, 120)
  skipQuote = true
  await page.getByText('Reconnecting', { exact: true }).waitFor()
  await page.getByText('Live', { exact: true }).waitFor()

  await page.goto(base + '/register')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await page.getByText('Demo balance').waitFor()
  assert.match(await page.locator('.balance').innerText(), /10,000\.00/)
  await page.getByRole('textbox', { name: 'Stake Virtual units', exact: true }).fill('25')
  await page.getByRole('button', { name: '5s', exact: true }).click()
  await page.getByRole('button', { name: 'Buy', exact: true }).click()
  await page.getByText(/Prediction #\d+ accepted/).waitFor()
  await page.getByRole('button', { name: 'Trades', exact: true }).click()
  await page.getByText(/^(Won|Lost|Refunded)$/, { exact: true }).waitFor({ timeout: 25000 })
  await page.getByRole('button', { name: 'Wallet activity' }).click()
  await page.getByRole('cell', { name: 'Prediction stake' }).waitFor()
  await page.getByRole('cell', { name: 'Opening balance' }).waitFor()

  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const dialog = page.locator('form')
  await dialog.getByLabel('Email').fill(email)
  await dialog.getByLabel('Password', { exact: true }).fill(password)
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByText('Demo balance').waitFor()
  await page.getByRole('button', { name: 'Trades', exact: true }).click()
  await page.getByText(/^(Won|Lost|Refunded)$/, { exact: true }).waitFor()

  await page.getByRole('button', { name: 'Security' }).click()
  await page.getByText(/Current session · expires/).waitFor()

  if (process.env.SIMULATOR_BROWSER_ADMIN === '1' && process.env.SIMULATOR_ROLE_COMMAND) {
    const customer = 'admin-target-' + crypto.randomUUID() + '@example.com'
    const signup = await fetch(base + '/api/v1/auth/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: customer, password: 'demo-' + crypto.randomUUID() }),
    })
    assert.equal(signup.status, 201)
    execFileSync(process.env.SIMULATOR_ROLE_COMMAND, [email, 'admin'])
    await page.reload()
    await page.getByRole('button', { name: 'Administration' }).click()
    await page.getByRole('heading', { name: 'Operations overview' }).waitFor()
    const row = page.getByRole('row').filter({ hasText: customer })
    await row.getByText('Matched', { exact: true }).waitFor()
    await row.getByRole('button', { name: 'Suspend' }).click()
    await page.getByLabel('Reason', { exact: true }).fill('Browser operations check')
    await page.getByRole('button', { name: 'Confirm' }).click()
    await row.getByText('Suspended', { exact: true }).waitFor()
    await page.getByText(new RegExp(customer + ' suspended by')).waitFor()
    await row.getByRole('button', { name: 'Restore' }).click()
    await page.getByLabel('Reason', { exact: true }).fill('Browser restore check')
    await page.getByRole('button', { name: 'Confirm' }).click()
    await row.getByText('Active', { exact: true }).waitFor()
    await page.getByText(new RegExp(customer + ' restored by')).waitFor()
    console.log('Admin browser flow passed: reconciliation, suspension, restoration, and audit.')
  }

  await page.getByRole('button', { name: 'Trade', exact: true }).click()
  for (const width of [1360, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 600 : 840 })
    const plot = await page.locator('.chart-canvas').boundingBox()
    assert.ok(plot && plot.height > 70, 'Chart collapsed at ' + width)
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight), 'Vertical scroll at ' + width)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Page overflow at ' + width)
  }
  assert.deepEqual(runtimeErrors, [])
  console.log('Browser flow passed: synthetic OTC chart, history, reconnect after a skipped quote, registration, prediction, settlement, ledger, login, and responsive layouts.')
} finally {
  await browser.close()
}
