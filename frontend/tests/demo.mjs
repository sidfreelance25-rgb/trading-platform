import assert from 'node:assert/strict'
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

try {
  await page.goto(base)
  await page.getByText('Live', { exact: true }).waitFor()
  assert.ok(await page.locator('.chart-canvas canvas').count())
  await page.getByLabel('Market', { exact: true }).selectOption('GBPUSD')
  await page.getByText('Live', { exact: true }).waitFor()
  await page.getByRole('combobox', { name: 'Candle interval' }).selectOption('15')
  await page.getByText('Live', { exact: true }).waitFor()
  await page.getByRole('combobox', { name: 'Chart style' }).selectOption('line')
  const [history] = await Promise.all([
    page.waitForResponse(response => response.url().includes('GBPUSD/candles?before=') && response.url().endsWith('interval=15') && response.ok()),
    page.getByRole('button', { name: 'Load earlier' }).click(),
  ])
  assert.equal((await history.json()).candles.length, 120)

  await page.getByRole('button', { name: 'Create demo account', exact: true }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await page.getByText('Demo balance').waitFor()
  assert.match(await page.locator('.balance').innerText(), /10,000\.00/)
  await page.getByRole('textbox', { name: 'Stake Virtual units', exact: true }).fill('25')
  await page.getByRole('button', { name: 'Higher', exact: true }).click()
  await page.getByText(/Prediction #\d+ accepted/).waitFor()
  await page.getByText(/^(Won|Lost|Refunded)$/, { exact: true }).waitFor({ timeout: 25000 })
  await page.getByRole('button', { name: 'Wallet activity' }).click()
  await page.getByRole('cell', { name: 'Prediction stake' }).waitFor()
  await page.getByRole('cell', { name: 'Opening balance' }).waitFor()

  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Email').fill(email)
  await dialog.getByLabel('Password').fill(password)
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByText('Demo balance').waitFor()
  await page.getByText(/^(Won|Lost|Refunded)$/, { exact: true }).waitFor()

  for (const width of [1360, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 840 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Page overflow at ' + width)
  }
  assert.deepEqual(runtimeErrors, [])
  console.log('Browser flow passed: live chart, history, registration, prediction, settlement, ledger, login, and responsive layouts.')
} finally {
  await browser.close()
}
