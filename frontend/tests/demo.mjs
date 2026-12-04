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
await page.routeWebSocket(/\/ws\/market\/GBPUSD-OTC\?rate=5&interval=15(&after=[0-9]+)?$/, client => {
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
  await page.getByRole('button',{name:/^Trading accounts, Demo/}).waitFor()
  const guest = await (await page.request.get(base + '/api/v1/me')).json()
  assert.equal(guest.balance, 1_000_000)
  assert.ok(guest.email.endsWith('@guest.invalid'))
  await page.setViewportSize({width: 320, height: 720})
  const accountPicker = page.getByRole('button', {name: /^Trading accounts,/})
  await accountPicker.click()
  await page.getByRole('button', {name: /Live Account/}).click()
  await page.getByRole('heading', {name: 'Real account'}).waitFor()
  await page.reload()
  await page.getByRole('heading', {name: 'Real account'}).waitFor()
  assert.equal(await page.locator('.chart-canvas').count(), 0)
  for (const endpoint of ['wallet', 'predictions', 'orders', 'sale-quotes']) {
    assert.equal((await page.request.get(base + '/api/v1/' + endpoint)).status(), 409)
  }
  assert.equal((await page.request.post(base + '/api/v1/predictions', {data:{}})).status(), 409)
  await accountPicker.click()
  await page.getByRole('button', {name: /Demo Account/}).click()
  await page.locator('.chart-account-badge').filter({hasText:'DEMO'}).waitFor()
  assert.equal((await (await page.request.get(base + '/api/v1/me')).json()).balance, guest.balance)
  await page.setViewportSize({width: 1360, height: 900})
  await page.reload()
  const sidebar = page.getByRole('navigation', { name: 'Workspace sections' })
  const accountMenu = page.getByLabel('Account menu')
  await accountMenu.click()
  await page.getByRole('link', { name: 'My profile' }).click()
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
  await page.getByRole('button', { name: 'Back to chart', exact: true }).click()
  await page.locator('[data-connection="Live"]').waitFor()
  await page.locator('.chart-canvas canvas').first().waitFor({ state: 'attached' })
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
  await page.locator('[data-connection="Live"]').waitFor()
  await page.locator('.ec-pair').getByRole('button', {name: 'Market', exact: true}).waitFor()
  await page.getByRole('button', { name: 'Candle interval', exact:true }).click()
  await page.getByRole('button',{name:'15s',exact:true}).click()
  await page.locator('[data-connection="Live"]').waitFor()
  await page.getByRole('button', { name: 'Chart style', exact:true }).click()
  await page.getByRole('button',{name:'Line',exact:true}).click()
  assert.equal(await page.getByRole('button', {name: 'Load earlier'}).count(), 0)
  skipQuote = true
  await page.locator('[data-connection="Reconnecting"]').waitFor()
  await page.locator('[data-connection="Live"]').waitFor()

  await page.goto(base + '/register')
  await page.getByLabel('Full name').fill('Browser tester')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await page.getByRole('button',{name:/^Trading accounts, Demo/}).waitFor()
  assert.match(await page.locator('.balance').innerText(), /10,000\.00/)
  await page.getByRole('textbox', { name: 'Amount Virtual units', exact: true }).fill('25')
  const duration = page.getByLabel('Duration Seconds', { exact: true })
  assert.equal(await duration.inputValue(), '60')
  const increase = page.getByRole('button', { name: 'Increase duration' })
  const decrease = page.getByRole('button', { name: 'Decrease duration' })
  assert.equal(await increase.isDisabled(), true)
  for (let expected = 59; expected >= 7; expected--) {
    await decrease.click()
    assert.equal(await duration.inputValue(), String(expected))
  }
  await increase.click()
  assert.equal(await duration.inputValue(), '8')
  await decrease.click()
  assert.equal(await duration.inputValue(), '7')
  const [accepted] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/api/v1/predictions') && response.request().method() === 'POST'),
    page.getByRole('button', { name: 'Order: Up', exact: true }).click(),
  ])
  assert.equal(accepted.status(), 201)
  const trade = await accepted.json()
  assert.equal(trade.accountType, 'demo')
  const blockedSwitch = await page.request.put(base + '/api/v1/trading-accounts/selected', {data:{type:'real'}})
  assert.equal(blockedSwitch.status(), 409)
  assert.equal(trade.duration, 7)
  assert.equal(Date.parse(trade.expiresAt) - Date.parse(trade.entryAt), 7000)
  await page.getByText(/Prediction #\d+ accepted/).waitFor()
  const recent = page.getByRole('region', { name: 'Recent trades' })
  await recent.getByText('Open', { exact: true }).waitFor()
  const chartResult = page.getByText('Trade #' + trade.id + ' result', { exact: false })
  await chartResult.waitFor({ state: 'attached', timeout: 20000 })
  const settledTrade = await (await page.request.get(base + '/api/v1/predictions/' + trade.id)).json()
  assert.equal(settledTrade.exitSecond, Math.floor(Date.parse(trade.expiresAt) / 1000))
  assert.ok(Date.parse(settledTrade.settledAt) >= Date.parse(trade.expiresAt))
  await chartResult.waitFor({ state: 'detached', timeout: 6000 })
  await recent.getByText(/^(Won|Lost|Refunded)$/, { exact: true }).waitFor()
  await recent.getByRole('button', { name: 'View all' }).click()
  await page.locator('#workspace-drawer').getByText(/(WIN|LOSS|REFUND) · Net /).waitFor()
  await page.locator('.topbar .balance').click()
  await page.getByRole('button', {name:'Wallet activity',exact:true}).click()
  await page.getByRole('cell', { name: 'Trade amount' }).waitFor()
  await page.getByRole('cell', { name: 'Opening balance' }).waitFor()

  await accountMenu.click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const dialog = page.locator('form')
  await dialog.getByLabel('Email').fill(email)
  await dialog.getByLabel('Password', { exact: true }).fill(password)
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('button',{name:/^Trading accounts, Demo/}).waitFor()
  await page.getByRole('button', { name: 'Trades', exact: true }).click()
  await page.locator('#workspace-drawer').getByRole('button', { name: 'History', exact: true }).click()
  await page.locator('#workspace-drawer').getByText(/(WIN|LOSS|REFUND) · Net /).waitFor()

  await accountMenu.click()
  await page.getByRole('link', { name: 'My profile' }).click()
  await page.getByText('Registered trader').waitFor()
  assert.equal(await profile.locator('.guest-account-actions').count(), 0)
  await page.getByRole('link', { name: 'Trading terminal' }).click()
  await accountMenu.click()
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

  await page.goto(base + '/trade')
  await sidebar.getByRole('button', { name: 'Funded', exact: true }).click()
  const funded = page.locator('#workspace-drawer').getByText('How a funded assessment works')
  await funded.waitFor()
  const fundedText = await funded.textContent()
  await page.getByRole('button', { name: 'Close workspace panel' }).click()
  for (const width of [1360, 768, 701]) {
    await page.setViewportSize({ width, height: 840 })
    assert.ok(await page.getByRole('button', { name: 'Order: Up', exact: true }).isVisible())
    assert.ok((await page.locator('.chart-canvas').boundingBox()).height > 70)
  }

  await page.setViewportSize({ width: 390, height: 840 })
  await page.reload()
  const tab = name => sidebar.getByRole('button', { name, exact: true })
  assert.deepEqual(await sidebar.getByRole('button').evaluateAll(items => items.map(item => item.getAttribute('aria-label'))),
    ['Home', 'Chart', 'Trades', 'Funded', 'Market', 'Help'])
  assert.equal(await tab('Chart').getAttribute('aria-current'), 'page')
  const up = page.getByRole('button', { name: 'Up', exact: true })
  const down = page.getByRole('button', { name: 'Down', exact: true })
  async function checkActions() {
    const [left, right, bar] = await Promise.all([down.boundingBox(), up.boundingBox(), sidebar.boundingBox()])
    assert.ok(left && right && bar && left.x < right.x && left.y === right.y && right.y + right.height <= bar.y,
      JSON.stringify({ left, right, bar }))
    for (const button of [up, down]) {
      assert.ok(await button.evaluate(element => {
        const box = element.getBoundingClientRect()
        return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
      }))
    }
  }
  for (const [width, height] of [[320, 600], [390, 840], [430, 850], [667, 320]]) {
    await page.setViewportSize({width, height})
    await page.waitForFunction(h => Math.abs(document.querySelector('.mobile-nav').getBoundingClientRect().bottom - h) < 2 &&
      Math.abs(document.querySelector('.trade-screen').getBoundingClientRect().height - h) < 2, height)
    assert.ok((await page.locator('.chart-canvas').boundingBox()).height >= 26)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.documentElement.scrollHeight <= innerHeight))
    await checkActions()
  }
  await page.setViewportSize({ width: 390, height: 840 })
  await page.locator('[data-connection="Live"]').waitFor()
  const chartView = () => page.locator('.chart-canvas').evaluate(host => host.dataset.view.split(',').map(Number))
  const goLive = page.getByRole('button', { name: 'Go to live' })
  await page.waitForFunction(() => document.querySelector('.chart-canvas').dataset.view)
  assert.equal(await goLive.count(), 0)
  {
    // Quotes must never move the visible window; only one recentering slide may happen in the sample.
    await page.waitForTimeout(1500)
    let [from, to] = await chartView(), moves = 0
    const width = to - from
    for (let i = 0; i < 32; i++) {
      await page.waitForTimeout(250)
      const [nextFrom, nextTo] = await chartView()
      if (nextFrom !== from) moves++
      assert.ok(Math.abs(nextTo - nextFrom - width) <= 1, 'visible time span changed without a gesture')
      assert.ok(nextFrom >= from, 'mobile chart moved history backwards')
      from = nextFrom
    }
    assert.ok(moves <= 3, 'mobile chart window moved on ' + moves + ' of 32 samples')
    const box = await page.locator('.chart-canvas').boundingBox()
    const y = box.y + box.height * 0.4
    const [before] = await chartView()
    await page.mouse.move(box.x + 40, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 20, y, { steps: 20 })
    await page.mouse.up()
    await page.mouse.move(box.x + 40, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 20, y, { steps: 20 })
    await page.mouse.up()
    await goLive.waitFor()
    for (let settled = 0, last; settled < 3;) {
      await page.waitForTimeout(300)
      const [now] = await chartView()
      settled = now === last ? settled + 1 : 0
      last = now
    }
    const [scrolled] = await chartView()
    assert.ok(scrolled < before, 'dragging did not move the chart back in time')
    await page.waitForTimeout(1500)
    assert.equal((await chartView())[0], scrolled, 'history moved while scrolled away')
    await goLive.click()
    await page.waitForFunction(() => !document.querySelector('.go-live'))
    await page.waitForTimeout(600)
    const [latestFrom, latestTo] = await chartView()
    assert.ok(latestFrom > scrolled && Math.abs(latestTo - latestFrom - width) <= 1, 'live button did not return to the latest candle')
  }
  await tab('Home').click()
  await page.getByRole('button', { name: 'Wallet activity' }).click()
  await page.getByRole('cell', { name: 'Opening balance' }).waitFor()
  await page.getByRole('button', { name: 'Back to Home' }).click()
  await page.getByRole('button', { name: 'Account settings' }).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).waitFor()
  await tab('Home').click()
  await page.getByRole('button', { name: 'Check in today' }).click()
  await page.getByRole('button', { name: 'Checked in today' }).waitFor()
  await tab('Funded').click()
  assert.equal(await page.getByText('How a funded assessment works').textContent(), fundedText)
  await tab('Help').click()
  await page.getByRole('button', { name: 'Trading Glossary' }).click()
  await page.getByText(/Entry is the price/).waitFor()
  await tab('Market').click()
  await page.getByLabel('Search markets').fill('GBPUSD')
  await page.getByRole('button', { name: 'Pin GBP / USD' }).click()
  await page.getByRole('button', { name: 'Pinned (1)' }).click()
  await page.getByRole('button', { name: 'Select GBP / USD' }).click()
  await page.getByRole('button', { name: 'Choose pair, GBP / USD' }).waitFor()
  await page.getByRole('button', { name: 'Pair information' }).click()
  await page.getByRole('heading', { name: 'Pair information' }).waitFor()
  await page.getByRole('button', { name: 'Back to Chart' }).click()
  const historyButton = page.getByRole('button', { name: 'Recent trades', exact: true })
  assert.equal(await historyButton.locator('.ec-mark').count(), 0)
  await historyButton.click()
  await historyButton.locator('.ec-mark svg').waitFor()
  assert.equal((await historyButton.locator('.ec-mark').innerText()).trim(), '')
  const sheet = page.getByRole('complementary', { name: 'Recent trade history' })
  await sheet.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
  const sheetBox = await sheet.boundingBox()
  const stageBox = await page.locator('.ec-stage').boundingBox()
  assert.ok(sheetBox.y > stageBox.y && Math.abs(sheetBox.y + sheetBox.height - stageBox.y - stageBox.height) < 2)
  await sheet.getByRole('button', { name: 'Close recent trades' }).click()
  assert.equal(await page.getByRole('button', { name: 'Candle interval' }).count(), 0)
  await page.getByRole('button', { name: 'Chart tools' }).click()
  await page.getByRole('button', { name: 'Chart tools' }).locator('.ec-mark svg').waitFor()
  const candleOptions = page.getByRole('group', { name: 'Candle interval options' })
  await candleOptions.waitFor()
  assert.deepEqual(await candleOptions.getByRole('button').allInnerTexts(),
    ['5s', '10s', '15s', '30s', '1m', '2m', '3m', '5m', '10m', '15m', '30m', '1h', '4h', '1d'])
  assert.equal(await candleOptions.getByRole('button', { pressed: true }).innerText(), '1m')
  assert.match(await page.locator('.expiry-trigger').innerText(), /01:00/)
  await page.getByRole('button', { name: 'Indicators', exact: true }).click()
  await page.getByRole('searchbox', { name: 'Search indicators' }).fill('SMA')
  await page.getByRole('button', { name: 'Close panel' }).click()
  await page.getByRole('button', { name: 'Drawing tools' }).click()
  await page.getByRole('button', { name: 'Pan', exact: true }).click()
  await page.getByRole('button', { name: 'Chart style' }).click()
  await page.getByRole('button', { name: 'Candlestick', exact: true }).click()
  assert.match(await page.locator('.mobile-ticket-pair').innerText(), /\d+%/)
  assert.equal(await page.locator('.ticket-estimate').getByText('Payout rate').count(), 0)
  await page.locator('.mobile-chart-header').getByRole('button', {name:/^Trading accounts/}).waitFor()
  assert.equal(await page.locator('.mobile-chart-header').getByRole('link', {name:'Deposit'}).getAttribute('href'), '/wallet/deposit')
  await page.getByRole('button', { name: 'Candle interval' }).click()
  await page.getByRole('button', { name: '15s', exact: true }).click()
  await page.locator('[data-connection="Live"]').waitFor()
  for (const label of ['1h', '4h', '1d']) {
    await page.getByRole('button', { name: 'Candle interval' }).click()
    await page.getByRole('button', { name: label, exact: true }).click()
    await page.locator('[data-connection="Live"]').waitFor()
    await page.waitForFunction(() => document.querySelector('.chart-canvas').dataset.view)
    assert.equal(await page.getByRole('button', { name: 'Candle interval' }).innerText(), label)
  }
  await page.getByRole('button', { name: 'Candle interval' }).click()
  await page.getByRole('button', { name: '15s', exact: true }).click()
  const amount = page.locator('#amount')
  await amount.fill('27')
  const canvas = await page.locator('.chart-canvas canvas').first().elementHandle()
  await tab('Trades').click()
  await page.getByRole('button', { name: 'Pending', exact: true }).waitFor()
  await tab('Chart').click()
  assert.ok(await canvas.evaluate(element => element.isConnected))
  assert.equal(await amount.inputValue(), '27')
  await page.getByRole('button', { name: 'Chart tools' }).click()
  assert.equal(await page.getByRole('button', { name: 'Candle interval' }).textContent(), '15s')
  const pickerButton = page.locator('.expiry-trigger')
  const expiryDialog = page.getByRole('dialog', {name:'Trade expiry'})
  await pickerButton.click()
  await expiryDialog.getByRole('button', {name:'15:00',exact:true}).click()
  assert.match(await pickerButton.innerText(), /15:00/)
  const [longTrade] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/predictions') && r.request().method()==='POST'),
    down.click(),
  ])
  assert.equal(longTrade.status(),201)
  const longPrediction = await longTrade.json()
  assert.equal(longPrediction.duration, 900)
  assert.equal(Date.parse(longPrediction.expiresAt) - Date.parse(longPrediction.entryAt), 900000)
  await pickerButton.click()
  await expiryDialog.getByRole('button', {name:'Time',exact:true}).click()
  assert.match(await pickerButton.innerText(), /^Time\s/)
  await expiryDialog.getByRole('button', {name:'Timer',exact:true}).click()
  assert.match(await pickerButton.innerText(), /^Timer\s+15:00/)
  await expiryDialog.getByRole('button', {name:'Time',exact:true}).click()
  await expiryDialog.locator('.expiry-presets button').nth(3).click()
  const [fixedExpiry] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/predictions') && r.request().method()==='POST'),
    up.click(),
  ])
  assert.equal(fixedExpiry.status(),201)
  assert.equal(Date.parse((await fixedExpiry.json()).expiresAt), fixedExpiry.request().postDataJSON().expiry*1000)
  const openTrades = page.getByRole('button', { name: 'Recent trades', exact: true })
  assert.equal(await openTrades.locator('.ec-mark').innerText(), '2')
  await openTrades.click()
  await openTrades.locator('.ec-mark svg').waitFor()
  assert.equal((await openTrades.locator('.ec-mark').innerText()).trim(), '')
  await page.getByRole('button', { name: 'Close recent trades' }).click()
  await page.getByRole('switch', { name: 'Order', exact: true }).check()
  const target = page.getByLabel('Opening price')
  await target.fill('999999')
  await page.setViewportSize({ width: 390, height: 365 })
  await checkActions()
  await page.setViewportSize({ width: 390, height: 840 })
  const [queued] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/api/v1/orders') && response.request().method() === 'POST'),
    up.click(),
  ])
  assert.equal(queued.status(), 201)
  assert.equal((await page.request.put(base + '/api/v1/trading-accounts/selected', {data:{type:'real'}})).status(), 409)
  await tab('Trades').click()
  await page.getByRole('button', { name: 'Pending', exact: true }).click()
  const [cancelled] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().includes('/api/v1/orders/')),
    page.getByRole('button', { name: 'Cancel order', exact: true }).click(),
  ])
  assert.ok(cancelled.ok())
  await page.getByText('No pending orders.').waitFor()
  const opening = Math.floor(Date.now() / 1000) + 3
  const scheduledInput = { mode: 'time', target: opening, duration: 5, instrument: 'GBPUSD-OTC',
    stake: 100, direction: 'UP', requestKey: crypto.randomUUID() }
  const scheduled = await page.request.post(base + '/api/v1/orders', { data: scheduledInput })
  assert.equal(scheduled.status(), 201)
  const { id: orderId } = await scheduled.json()
  const retryOrder = await page.request.post(base + '/api/v1/orders', { data: scheduledInput })
  assert.equal(retryOrder.status(), 200)
  assert.equal((await retryOrder.json()).id, orderId)
  async function poll(read, ready) {
    for (let attempt = 0; attempt < 50; attempt++) {
      const value = await read()
      if (ready(value)) return value
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    assert.fail('Timed out waiting for trade state')
  }
  const triggered = await poll(async () => {
    const orders = await (await page.request.get(base + '/api/v1/orders')).json()
    return orders.find(order => order.id === orderId)
  }, order => order?.status === 'Triggered')
  const readTrade = async () => {
    const response = await page.request.get(base + '/api/v1/predictions/' + triggered.tradeId)
    assert.ok(response.ok(), await response.text())
    return response.json()
  }
  const shortPrediction = await readTrade()
  assert.equal(shortPrediction.outcome, 'OPEN')
  assert.equal(Date.parse(shortPrediction.entryAt), opening * 1000)
  assert.equal(Date.parse(shortPrediction.expiresAt), (opening + 5) * 1000)
  await page.reload()
  assert.equal((await readTrade()).expiresAt, shortPrediction.expiresAt)
  const shortSettled = await poll(readTrade, trade => trade.outcome !== 'OPEN')
  assert.equal(shortSettled.exitSecond, opening + 5)
  const delay = Date.parse(shortSettled.settledAt) - Date.parse(shortSettled.expiresAt)
  assert.ok(delay >= 0 && delay < 1000, 'Settlement delay: ' + delay + 'ms')
  const saleContext = await browser.newContext({viewport:{width:320,height:720}})
  try {
    const client = saleContext.request
    await client.post(base + '/api/v1/auth/demo', {data:{}})
    const me = async () => (await client.get(base + '/api/v1/me')).json()
    const initial = (await me()).balance
    const input = {instrument:'GBPUSD-OTC', direction:'DOWN', duration:60, stake:2500}
    const opened = await client.post(base + '/api/v1/predictions',{data:{...input,requestKey:crypto.randomUUID()}})
    assert.equal(opened.status(),201)
    const parent = await opened.json()
    const offers = async () => (await client.get(base + '/api/v1/sale-quotes')).json()
    const first = (await offers()).find(q=>q.tradeId===parent.id)
    const sellURL = base + '/api/v1/predictions/' + parent.id + '/sell'
    assert.equal((await page.request.post(sellURL,{data:{token:first.token}})).status(),404)
    const salePage = await saleContext.newPage()
    await salePage.goto(base+'/trade')
    await salePage.getByRole('button',{name:'Recent trades',exact:true}).click()
    const card = salePage.locator('.active-trade-list article').filter({hasText:'Trade #'+parent.id})
    await card.getByRole('button',{name:/Double up/}).click()
    const [doubled] = await Promise.all([
      salePage.waitForResponse(r=>r.url().endsWith('/predictions') && r.request().method()==='POST'),
      card.getByRole('button',{name:'Confirm double up'}).click()
    ])
    assert.equal(doubled.status(),201)
    const child = await doubled.json()
    assert.equal(child.parentId,parent.id)
    const duplicate = await client.post(base+'/api/v1/predictions',{data:doubled.request().postDataJSON()})
    assert.equal(duplicate.status(),200)
    assert.equal((await duplicate.json()).id,child.id)
    assert.equal((await me()).balance,initial-2*input.stake)
    await poll(offers, qs=>qs.some(q=>q.tradeId===parent.id && q.token!==first.token))
    assert.equal((await client.post(sellURL,{data:{token:first.token}})).status(),409)
    await card.getByRole('button',{name:/Sell now/}).click()
    await card.getByText(/Receive .*Net/).waitFor()
    const [sold] = await Promise.all([
      salePage.waitForResponse(r=>r.url()===sellURL && r.request().method()==='POST'),
      card.getByRole('button',{name:'Confirm sale'}).click()
    ])
    assert.equal(sold.status(),200)
    const {credit} = await sold.json()
    assert.equal((await client.post(sellURL,{data:sold.request().postDataJSON()})).status(),200)
    assert.equal((await me()).balance,initial-2*input.stake+credit)
    const closed = await (await client.get(base+'/api/v1/predictions/'+parent.id)).json()
    assert.equal(closed.outcome,'SOLD')
    assert.ok(Date.parse(closed.settledAt)<Date.parse(closed.expiresAt))
    assert.equal((await offers()).some(q=>q.tradeId===parent.id),false)
    const repeatClosed = await client.post(base+'/api/v1/predictions',{data:{...input,parentId:parent.id,requestKey:crypto.randomUUID()}})
    assert.equal(repeatClosed.status(),409)
    await salePage.reload()
    await salePage.getByRole('button',{name:'Trades',exact:true}).click()
    await salePage.getByRole('button',{name:'History',exact:true}).click()
    await salePage.getByText(/Sold early · Net/).waitFor()
  } finally { await saleContext.close() }
  console.log('Mobile workspace passed: desktop content parity, six tabs, sizing, pair selection, chart continuity, and pending orders.')
  assert.deepEqual(runtimeErrors, [])
  console.log('Browser flow passed: synthetic OTC chart, history, reconnect after a skipped quote, registration, prediction, settlement, ledger, login, and responsive layouts.')
} finally {
  await browser.close()
}
