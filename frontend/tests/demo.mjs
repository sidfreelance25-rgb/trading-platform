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
  const sidebar = page.getByRole('navigation', { name: 'Workspace sections' })
  await sidebar.getByRole('link', { name: 'My profile' }).click()
  await page.getByText('Guest trader').waitFor()
  const profile = page.getByRole('main')
  await profile.getByRole('link', { name: 'Sign in', exact: true }).click()
  await page.waitForURL('**/login')
  await page.goBack()
  await profile.getByRole('link', { name: 'Sign up', exact: true }).click()
  await page.waitForURL('**/register')
  await page.goBack()
  assert.equal((await (await page.request.get(base + '/api/v1/me')).json()).email, guest.email)
  await page.getByRole('link', { name: 'Deposit', exact: true }).click()
  await page.getByRole('heading', { name: 'Deposit', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Digital wallets', exact: true }).click()
  await page.getByText('UPI', { exact: true }).waitFor()
  assert.equal(await page.getByText('Bank transfer', { exact: true }).count(), 0)
  await page.getByRole('link', { name: 'Withdrawal', exact: true }).click()
  await page.getByRole('heading', { name: 'Withdrawal', exact: true }).waitFor()
  await page.getByText('No withdrawal requests.', { exact: true }).waitFor()
  await page.getByRole('link', { name: 'Wallet activity', exact: true }).click()
  await page.getByRole('cell', { name: 'Opening balance', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Trade', exact: true }).click()
  await page.getByText('Live', { exact: true }).waitFor()
  assert.ok(await page.locator('.chart-canvas canvas').count())
  const marketSelect = page.getByRole('region', { name: 'Market price chart' }).getByLabel('Market', { exact: true })
  await marketSelect.click()
  const picker = page.getByRole('dialog', {name: 'Select trade pair'})
  await picker.getByRole('button', {name:'Crypto',exact:true}).click()
  await picker.getByText('No matching markets.').waitFor()
  await picker.getByRole('button', {name:'Currencies',exact:true}).click()
  await picker.getByLabel('Search markets').fill('GBPUSD')
  await picker.getByRole('button', {name:'Pin GBP / USD',exact:true}).click()
  await picker.getByRole('button', {name:'Select GBP / USD',exact:true}).click()
  assert.ok(await marketSelect.evaluate(select => document.activeElement === select))
  await page.getByText('Live', { exact: true }).waitFor()
  await page.locator('.ec-pair').getByRole('button', {name: 'Market', exact: true}).waitFor()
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
  await page.getByLabel('Full name').fill('Browser tester')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await page.getByText('Wallet balance').waitFor()
  assert.match(await page.locator('.balance').innerText(), /10,000\.00/)
  await page.getByRole('textbox', { name: 'Amount Virtual units', exact: true }).fill('25')
  const duration = page.getByLabel('Duration Seconds', { exact: true })
  assert.equal(await duration.inputValue(), '5')
  const increase = page.getByRole('button', { name: 'Increase duration' })
  const decrease = page.getByRole('button', { name: 'Decrease duration' })
  assert.equal(await decrease.isDisabled(), true)
  for (const expected of ['6', '7', '8']) {
    await increase.click()
    assert.equal(await duration.inputValue(), expected)
  }
  await decrease.click()
  assert.equal(await duration.inputValue(), '7')
  const [accepted] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/api/v1/predictions') && response.request().method() === 'POST'),
    page.getByRole('button', { name: 'Order: Up', exact: true }).click(),
  ])
  assert.equal(accepted.status(), 201)
  const trade = await accepted.json()
  assert.equal(trade.duration, 7)
  assert.equal(Math.floor(Date.parse(trade.expiresAt) / 1000) - trade.entrySecond, 7)
  await page.getByText(/Prediction #\d+ accepted/).waitFor()
  const recent = page.getByRole('region', { name: 'Recent trades' })
  await recent.getByText('Open', { exact: true }).waitFor()
  const chartResult = page.getByText('Trade #' + trade.id + ' result', { exact: false })
  await chartResult.waitFor({ state: 'attached', timeout: 20000 })
  await chartResult.waitFor({ state: 'detached', timeout: 6000 })
  await recent.getByText(/^(Won|Lost|Refunded)$/, { exact: true }).waitFor()
  await recent.getByRole('button', { name: 'View all' }).click()
  await page.getByRole('table').getByText(/^(Won|Lost|Refunded)$/, { exact: true }).waitFor({ timeout: 25000 })
  await page.getByRole('button', { name: 'Wallet activity' }).click()
  await page.getByRole('cell', { name: 'Trade amount' }).waitFor()
  await page.getByRole('cell', { name: 'Opening balance' }).waitFor()

  await sidebar.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const dialog = page.locator('form')
  await dialog.getByLabel('Email').fill(email)
  await dialog.getByLabel('Password', { exact: true }).fill(password)
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByText('Wallet balance').waitFor()
  await page.getByRole('button', { name: 'Trades', exact: true }).click()
  await page.getByRole('table').getByText(/^(Won|Lost|Refunded)$/, { exact: true }).waitFor()

  await page.getByRole('link', { name: 'My profile' }).click()
  await page.getByText('Registered trader').waitFor()
  assert.equal(await profile.locator('.guest-account-actions').count(), 0)
  await page.getByRole('link', { name: 'Trading terminal' }).click()
  await page.getByRole('button', { name: 'Security' }).click()
  await page.getByText(/Current session · expires/).waitFor()

  if (process.env.SIMULATOR_BROWSER_ADMIN === '1' && process.env.SIMULATOR_ROLE_COMMAND) {
    const customer = 'admin-target-' + crypto.randomUUID() + '@example.com'
    await page.goto(base + '/admin')
    await page.getByText('Administrator access required.', { exact: true }).waitFor()
    assert.equal((await page.request.get(base + '/api/v1/admin/transactions')).status(), 403)
    execFileSync(process.env.SIMULATOR_ROLE_COMMAND, [email, 'admin'])
    try {
      await page.goto(base + '/trade')
      await page.waitForURL(base + '/admin')
      const staffSearch = await page.request.get(base + '/api/v1/admin/customers?' + new URLSearchParams({ q: email }))
      assert.deepEqual((await staffSearch.json()).customers, [])
      for (const kind of ['registered', 'guest']) {
        const response = await page.request.get(base + '/api/v1/admin/customers?kind=' + kind)
        const { customers } = await response.json()
        assert.ok(customers.every(item => item.role === 'user' && item.email.endsWith('@guest.invalid') === (kind === 'guest')))
      }
      await page.getByRole('heading', { name: 'Operations overview' }).waitFor()
      await page.getByRole('button', { name: 'Add user', exact: true }).click()
      await page.getByLabel('Email', { exact: true }).fill(customer)
      const customerPassword = 'demo-' + crypto.randomUUID()
      await page.getByLabel('Initial password').fill(customerPassword)
      await page.getByRole('button', { name: 'Create user', exact: true }).click()
      await page.getByText('Created ' + customer).waitFor()
      const findCustomer = async () => {
        await page.getByRole('button', { name: 'Users', exact: true }).click()
        await page.getByLabel('Search users').fill(customer)
        await page.getByRole('button', { name: 'Apply filters' }).click()
        await page.getByRole('row').filter({ hasText: customer }).locator('summary').click()
      }
      await findCustomer()
      const row = page.getByRole('row').filter({ hasText: customer })
      await row.getByText('Matched', { exact: true }).waitFor()
      const customerContext = await browser.newContext()
      const login = await customerContext.request.post(base + '/api/v1/auth/login', { data: { email: customer, password: customerPassword } })
      assert.equal(login.status(), 200)
      const createdTrade = await customerContext.request.post(base + '/api/v1/predictions', {
        data: { instrument: 'EURUSD-OTC', direction: 'UP', duration: 5, stake: 2500, requestKey: crypto.randomUUID() },
      })
      assert.equal(createdTrade.status(), 201)
      await row.getByRole('button', { name: 'Add balance', exact: true }).click()
      await page.getByLabel('Virtual units', { exact: true }).fill('12.50')
      await page.getByLabel('Reason', { exact: true }).fill('Browser wallet credit check')
      const [credit] = await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/credit')),
        page.getByRole('button', { name: 'Confirm', exact: true }).click(),
      ])
      assert.equal(credit.status(), 204)
      const replay = await page.request.post(credit.url(), { data: credit.request().postDataJSON() })
      assert.equal(replay.status(), 204)
      await row.getByRole('button', { name: 'Suspend' }).click()
      await page.getByLabel('Reason', { exact: true }).fill('Browser operations check')
      await page.getByRole('button', { name: 'Confirm' }).click()
      await row.getByText('Suspended', { exact: true }).waitFor()
      const reservedEmail = await customerContext.request.post(base + '/api/v1/auth/register', { data: { name: 'Browser tester', email: customer, password } })
      assert.equal(reservedEmail.status(), 409)
      await page.getByRole('button', {name: 'Access audit'}).click()
      await page.getByText(new RegExp(customer + ' suspended by')).waitFor()
      await findCustomer()
      await row.getByRole('button', { name: 'Restore' }).click()
      await page.getByLabel('Reason', { exact: true }).fill('Browser restore check')
      await page.getByRole('button', { name: 'Confirm' }).click()
      await row.getByText('Active', { exact: true }).waitFor()
      await page.getByRole('button', {name: 'Access audit'}).click()
      await page.getByText(new RegExp(customer + ' restored by')).waitFor()
      await findCustomer()
      const restoredLogin = await customerContext.request.post(base + '/api/v1/auth/login', { data: { email: customer, password: customerPassword } })
      assert.equal(restoredLogin.status(), 200)
      await row.getByRole('button', { name: 'Delete', exact: true }).click()
      await page.getByLabel('Reason', { exact: true }).fill('Browser deletion check')
      await page.getByRole('button', { name: 'Confirm', exact: true }).click()
      await row.getByText('Deleted', { exact: true }).waitFor()
      assert.equal((await customerContext.request.get(base + '/api/v1/me')).status(), 401)
      const deletedLogin = await customerContext.request.post(base + '/api/v1/auth/login', { data: { email: customer, password: customerPassword } })
      assert.equal(deletedLogin.status(), 401)
      await customerContext.close()
      await row.getByRole('button', { name: 'Wallet', exact: true }).click()
      await page.getByLabel('Type', { exact: true }).selectOption('ADMIN_CREDIT')
      await page.getByRole('button', { name: 'Apply filters', exact: true }).click()
      await page.getByRole('cell', { name: '12.50', exact: true }).waitFor()
      assert.equal(await page.getByRole('cell', { name: 'ADMIN_CREDIT', exact: true }).count(), 1)
      await page.getByRole('row').filter({ hasText: customer })
        .filter({ has: page.getByRole('cell', { name: 'ADMIN_CREDIT', exact: true }) })
        .getByText('Deleted', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Trade transactions', exact: true }).click()
      await page.getByLabel('Email', { exact: true }).fill(customer)
      await page.getByLabel('Account status', { exact: true }).selectOption('deleted')
      await page.getByRole('button', { name: 'Apply filters', exact: true }).click()
      await page.getByRole('row').filter({ hasText: customer }).getByRole('cell', { name: 'EURUSD-OTC', exact: true }).waitFor()
      await page.getByRole('button', { name: 'Admin activity', exact: true }).click()
      await page.getByRole('row').filter({ hasText: customer })
        .getByRole('cell', { name: 'Browser deletion check', exact: true }).waitFor()
      const verifyEmailReuse = async (address, oldPassword) => {
        const context = await browser.newContext()
        try {
          const newPassword = 'replacement-' + crypto.randomUUID()
          const signup = await context.request.post(base + '/api/v1/auth/register', {
            data: { name: 'Browser tester', email: address.toUpperCase(), password: newPassword },
          })
          assert.equal(signup.status(), 201)
          assert.equal((await signup.json()).balance, 1_000_000)
          const predictions = await context.request.get(base + '/api/v1/predictions')
          assert.deepEqual(await predictions.json(), [])
          const ledger = await context.request.get(base + '/api/v1/wallet/transactions')
          assert.deepEqual((await ledger.json()).map(item => item.kind), ['OPENING'])
          const failedLogin = await context.request.post(base + '/api/v1/auth/login', { data: { email: address, password: oldPassword } })
          assert.equal(failedLogin.status(), 401)
          const login = await context.request.post(base + '/api/v1/auth/login', { data: { email: address, password: newPassword } })
          assert.equal(login.status(), 200)
          const accounts = await page.request.get(base + '/api/v1/admin/customers?' + new URLSearchParams({ q: address }))
          const { customers } = await accounts.json()
          assert.deepEqual(customers.map(item => item.deleted), [true, false])
          assert.notEqual(customers[0].id, customers[1].id)
          const history = await page.request.get(base + '/api/v1/admin/transactions?' + new URLSearchParams({ q: address }))
          const { items } = await history.json()
          assert.ok(items.some(item => item.accountId === customers[0].id && item.deleted))
          assert.ok(items.some(item => item.accountId === customers[1].id && !item.deleted))
        } finally {
          await context.close()
        }
      }
      await verifyEmailReuse(customer, customerPassword)
      const owner = 'self-delete-' + crypto.randomUUID() + '@example.com'
      const ownerContext = await browser.newContext()
      try {
        const signup = await ownerContext.request.post(base + '/api/v1/auth/register', { data: { name: 'Browser tester', email: owner, password } })
        assert.equal(signup.status(), 201)
        const trade = await ownerContext.request.post(base + '/api/v1/predictions', {
          data: { instrument: 'EURUSD-OTC', direction: 'UP', duration: 5, stake: 500, requestKey: crypto.randomUUID() },
        })
        assert.equal(trade.status(), 201)
        const profilePage = await ownerContext.newPage()
        await profilePage.goto(base + '/profile')
        await profilePage.getByRole('button', { name: 'Delete my account' }).click()
        await profilePage.getByLabel('Current password').fill('incorrect-password')
        await profilePage.getByRole('button', { name: 'Confirm deletion' }).click()
        await profilePage.getByText('Password is incorrect.', { exact: true }).waitFor()
        await profilePage.getByLabel('Current password').fill(password)
        await profilePage.getByRole('button', { name: 'Confirm deletion' }).click()
        await profilePage.waitForURL(base + '/')
        assert.equal((await ownerContext.request.get(base + '/api/v1/me')).status(), 401)
        for (const view of ['transactions', 'trades']) {
          const history = await page.request.get(base + '/api/v1/admin/' + view + '?' + new URLSearchParams({ q: owner, status: 'deleted' }))
          assert.equal(history.status(), 200)
          const { items } = await history.json()
          assert.ok(items.length > 0 && items.every(item => item.email === owner && item.deleted))
        }
      } finally {
        await ownerContext.close()
      }
      await verifyEmailReuse(owner, password)
      console.log('Admin browser flow passed: access, creation, reconciliation, credit replay, filters, history, suspension, restoration, deletion, and audit.')
    } finally {
      execFileSync(process.env.SIMULATOR_ROLE_COMMAND, [email, 'user'])
    }
    await page.goto(base + '/trade')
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
