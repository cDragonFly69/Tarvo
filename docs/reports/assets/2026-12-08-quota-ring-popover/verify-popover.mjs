import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'
import {
  callFixtureServer,
  ensureFixtureServer,
  stopFixtureServer
} from '../../../../config/scripts/component-fixtures/fixture-server-client.mjs'

const outDir = import.meta.dirname
const checks = []
const pageErrors = []
let browser
let fixtureServer
function check(name, condition) {
  assert.ok(condition, name)
  checks.push(name)
}

try {
  fixtureServer = await ensureFixtureServer()
  browser = await chromium.launch({ headless: true, channel: 'chrome' })
  const page = await browser.newPage({
    viewport: { width: 900, height: 960 },
    reducedMotion: 'reduce'
  })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (error) => pageErrors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') {
      pageErrors.push(message.text())
    }
  })
  await page.goto(`${fixtureServer.url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))

  async function render(name, theme = 'light') {
    await page.evaluate(
      ([name, theme]) =>
        window.__tavroComponentFixtureHost.render(
          `status-bar/usage/ProviderQuotaPopoverCard:${name}`,
          theme
        ),
      [name, theme]
    )
    await page.waitForFunction(() =>
      ['ready', 'error'].includes(document.documentElement.dataset.fixtureState)
    )
    assert.equal(await page.locator('html').getAttribute('data-fixture-state'), 'ready')
  }
  const ring = page.locator('[data-provider-quota-ring="antigravity"]')
  const card = page.locator('[data-provider-quota-card="antigravity"]')
  const fixture = page.locator('[data-quota-fixture]')
  const picker = page.getByRole('combobox', { name: '选择查看的账号' })
  const close = page.getByRole('button', { name: '关闭额度面板', exact: true })

  await render('interaction')
  await page.locator('[data-fixture-action="failure"]').focus()
  await ring.hover()
  await card.waitFor({ state: 'visible' })
  check(
    'hover opens without moving keyboard focus',
    await page.evaluate(() => !document.activeElement?.closest('[data-provider-quota-card]'))
  )
  await page.mouse.move(880, 20)
  await card.waitFor({ state: 'hidden' })
  check('hover preview closes on pointer leave', true)
  check(
    'hover close preserves the previously focused control',
    await page
      .locator('[data-fixture-action="failure"]')
      .evaluate((button) => document.activeElement === button)
  )

  await ring.focus()
  await ring.press('Enter')
  await card.waitFor({ state: 'visible' })
  await page.waitForFunction(() =>
    Boolean(document.activeElement?.closest('[data-provider-quota-card]'))
  )
  check('keyboard open moves focus into quota panel', true)
  check(
    'overview shows both model pools and four quota rows',
    (await card.locator('[data-quota-metric]').count()) === 4
  )
  check(
    '4% is low quota rather than exhausted',
    await card
      .locator('[data-quota-tier="critical-dashed"]')
      .innerText()
      .then((text) => text.includes('低额度') && !text.includes('已耗尽'))
  )
  await page.getByRole('tab', { name: 'Gemini', exact: true }).click()
  check('Gemini tab shows two rows', (await card.locator('[data-quota-metric]').count()) === 2)
  await page.getByRole('tab', { name: 'Gemini', exact: true }).press('ArrowRight')
  await page.waitForFunction(() =>
    document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.includes('Claude')
  )
  check(
    'arrow keys select the next model pool',
    (await card.locator('[data-quota-model-group]').getAttribute('data-quota-model-group')) ===
      'Claude / GPT'
  )

  await picker.click()
  await page.getByRole('option', { name: 'backup@example.invalid', exact: true }).click()
  check(
    'viewing another account does not call switch',
    (await fixture.getAttribute('data-switch-count')) === '0'
  )
  check(
    'viewed account is explicitly marked as view only',
    await picker.innerText().then((text) => text.includes('仅查看此账号'))
  )
  check(
    'account change resets the model navigation',
    (await card.locator('[data-quota-metric]').count()) === 4
  )
  await page.mouse.move(880, 20)
  check(
    'account picker interaction pins the parent panel',
    (await ring.getAttribute('data-pinned')) === 'true'
  )
  await page.getByRole('button', { name: '切换账号', exact: true }).click()
  check(
    'explicit switch dispatches exactly once',
    (await fixture.getAttribute('data-switch-count')) === '1'
  )
  check(
    'switch button is disabled while awaiting a response',
    await page.getByRole('button', { name: '正在切换…', exact: true }).isDisabled()
  )
  await page.locator('[data-fixture-action="failure"]').evaluate((button) => button.click())
  check(
    'failed response keeps the original active account',
    await picker.innerText().then((text) => text.includes('仅查看此账号'))
  )
  check(
    'failed response makes switching available again',
    await page.getByRole('button', { name: '切换账号', exact: true }).isEnabled()
  )
  await page.getByRole('button', { name: '切换账号', exact: true }).click()
  await page.locator('[data-fixture-action="success"]').evaluate((button) => button.click())
  check(
    'only the response marks the viewed account active',
    await picker.innerText().then((text) => text.includes('当前使用'))
  )
  await page.getByRole('button', { name: '刷新使用数据', exact: true }).click()
  check(
    'refresh uses the existing callback',
    (await fixture.getAttribute('data-refresh-count')) === '1'
  )
  await page.getByRole('button', { name: '管理提供商', exact: true }).click()
  check(
    'manage providers uses the existing callback',
    (await fixture.getAttribute('data-manage-count')) === '1'
  )
  await close.click()
  await card.waitFor({ state: 'hidden' })
  check('close button dismisses the quota panel', true)

  await render('interaction', 'dark')
  await ring.click()
  await picker.click()
  await page.getByRole('option', { name: 'readonly@example.invalid', exact: true }).click()
  check(
    'read-only account has no switch action',
    (await page.getByRole('button', { name: '切换账号', exact: true }).count()) === 0
  )
  await picker.click()
  await page.getByRole('option', { name: 'backup@example.invalid', exact: true }).click()
  await page.locator('[data-fixture-action="remove"]').evaluate((button) => button.click())
  check(
    'removed viewed account returns to active account',
    await picker.innerText().then((text) => text.includes('work@example.invalid'))
  )
  await page.getByRole('tab', { name: 'Claude / GPT', exact: true }).click()
  await page.locator('[data-fixture-action="single-pool"]').evaluate((button) => button.click())
  check(
    'model pool removal drops redundant tabs',
    (await card.getByRole('tablist').count()) === 0 &&
      (await card.locator('[data-quota-metric]').count()) === 2
  )
  await page.keyboard.press('Escape')
  await card.waitFor({ state: 'hidden' })
  check('Escape dismisses a pinned panel', true)

  await render('interaction')
  await ring.focus()
  await ring.press('Enter')
  await card.waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() =>
    document.activeElement?.matches('[data-provider-quota-ring="antigravity"]')
  )
  check('keyboard dismissal returns focus to the ring', true)

  await render('interaction', 'dark')
  await ring.click()
  await card.waitFor({ state: 'visible' })
  await page.screenshot({ path: path.join(outDir, 'popover-in-context.dark.png') })
  await page.mouse.click(880, 20)
  await card.waitFor({ state: 'hidden' })
  check('outside click dismisses a pinned panel', true)

  await page.setViewportSize({ width: 360, height: 900 })
  await render('narrowInteraction')
  await ring.click()
  await card.waitFor({ state: 'visible' })
  const panel = page.locator('[data-slot="popover-content"]')
  const box = await panel.boundingBox()
  check(
    'narrow popover remains within the viewport',
    box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 360 && box.y + box.height <= 900
  )
  check(
    'narrow popover has no horizontal overflow',
    await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)
  )
  await page.getByRole('button', { name: '管理提供商', exact: true }).scrollIntoViewIfNeeded()
  check(
    'narrow footer remains reachable by scrolling',
    await page.getByRole('button', { name: '管理提供商', exact: true }).isVisible()
  )
  await panel.evaluate((node) => {
    node.scrollTop = 0
  })
  await page.screenshot({ path: path.join(outDir, 'popover-narrow.light.png') })
  await close.click()
  await page.setViewportSize({ width: 900, height: 960 })

  await render('singleAccount')
  check(
    'single account and single pool omit selectors',
    (await page.getByRole('tablist').count()) === 0 &&
      (await page.getByRole('combobox').count()) === 0
  )
  await render('unknown')
  check(
    'initial fetch shows loading without a fabricated percentage or error',
    (await page.locator('[data-quota-metric]').count()) === 0 &&
      (await card
        .innerText()
        .then((text) => text.includes('正在刷新') && !text.includes('无法获取')))
  )
  await render('failed')
  check(
    'uncached error is visible without fabricated quota',
    (await page.locator('[data-quota-metric]').count()) === 0 &&
      (await page.getByText('网络问题', { exact: true }).count()) === 1
  )
  await render('cachedError')
  check(
    'cached errors retain rows with explicit stale notice',
    (await page.locator('[data-quota-metric]').count()) === 4 &&
      (await page.getByText('刷新失败——显示缓存数据', { exact: false }).count()) > 0
  )
  check(
    'failed backups are not recommended',
    (await page.getByText('建议切换', { exact: true }).count()) === 0
  )
  await render('resetUnknown')
  check(
    '0% is exhausted and unknown reset time stays unknown',
    (await page.getByText('已耗尽', { exact: true }).count()) === 4 &&
      (await page.getByText('重置时间未知', { exact: true }).count()) === 4
  )
  await render('longAccount')
  check(
    'long identities do not overflow the card',
    await card.evaluate((node) => node.scrollWidth <= node.clientWidth)
  )
  await render('english')
  check(
    'English locale uses English quota navigation and actions',
    (await page.getByRole('tab', { name: 'Overview', exact: true }).count()) === 1 &&
      (await page.getByRole('button', { name: 'Switch account', exact: true }).count()) === 1
  )
  check('no browser errors', pageErrors.length === 0)
  const renderResults = await callFixtureServer(fixtureServer.url, 'shot', {
    ids: [
      'overview',
      'narrow',
      'english',
      'singleAccount',
      'unknown',
      'failed',
      'cachedError',
      'resetUnknown',
      'longAccount'
    ].map((name) => `status-bar/usage/ProviderQuotaPopoverCard:${name}`),
    theme: 'both',
    scale: 1,
    outDir
  })
  check(
    'all 18 final light and dark captures have no page errors',
    renderResults.results.length === 18 &&
      renderResults.results.every((result) => !result.error && result.pageErrors.length === 0)
  )
  await writeFile(
    path.join(outDir, 'render-results.json'),
    `${JSON.stringify(renderResults, null, 2)}\n`
  )
  await writeFile(
    path.join(outDir, 'interaction-results.json'),
    `${JSON.stringify(
      {
        passed: checks.length,
        checks,
        pageErrors,
        viewport: [900, 960],
        narrowViewport: [360, 900],
        reducedMotion: true,
        note: 'Real renderer components with synthetic quota data; callback receipts are simulated, no real credentials switched.'
      },
      null,
      2
    )}\n`
  )
  console.log(JSON.stringify({ passed: checks.length, pageErrors }))
} catch (error) {
  await writeFile(
    path.join(outDir, 'interaction-results.json'),
    `${JSON.stringify({ passed: checks.length, checks, pageErrors, error: error.message }, null, 2)}\n`
  )
  throw error
} finally {
  await browser?.close()
  if (fixtureServer?.started) {
    await stopFixtureServer()
  }
}
