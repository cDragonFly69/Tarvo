import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const evidence = import.meta.dirname
const root = resolve(evidence, '../../../..')
const result = {
  environment: 'Real usage modal and account RPC client; synthetic records and account responses.',
  checks: [],
  errors: [],
  passed: false,
  browserClosed: false,
  serverClosed: false
}
let browser
let server
let cleanupPromise
const cleanup = () =>
  (cleanupPromise ??= (async () => {
    await browser?.close()
    result.browserClosed = true
    await server?.close()
    result.serverClosed = true
    writeFileSync(join(evidence, 'layout-results.json'), `${JSON.stringify(result, null, 2)}\n`)
  })())
process.once('SIGTERM', () => {
  result.errors.push('Verification timed out')
  void cleanup().then(() => process.exit(1))
})

try {
  server = await createServer({
    configFile: join(root, 'config/vite.fixtures.config.ts'),
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false }
  })
  await server.listen()
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (error) => result.errors.push(error.message))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  )
  await page.goto(`${origin}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  const render = async (theme) => {
    await page.evaluate(
      (theme) =>
        window.__tavroComponentFixtureHost.render('stats/t3-code/T3UsageModal:logOverview', theme),
      theme
    )
    await page.waitForFunction(() =>
      ['ready', 'error'].includes(document.documentElement.dataset.fixtureState)
    )
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.fixtureError ?? null),
      null
    )
    await page.locator('#component-fixture-frame').evaluate((frame) => {
      frame.style.width = '100%'
    })
    await page
      .getByText('antigravity-cli · 当前：current.google@example.com', { exact: true })
      .waitFor()
  }
  const screenshot = async (name) => {
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
          .map((animation) => animation.finished.catch(() => {}))
      )
    )
    await page.screenshot({ path: join(evidence, `${name}.png`) })
  }

  for (const viewport of [
    { width: 1668, height: 900 },
    { width: 1100, height: 820 },
    { width: 390, height: 844 }
  ]) {
    await page.setViewportSize(viewport)
    for (const theme of ['light', 'dark']) {
      await render(theme)
      await screenshot(`usage-log-${viewport.width}-${theme}-initial`)
      const geometry = await page.evaluate(() => {
        const scroll = document.querySelector('[data-usage-log-scroll]')
        const table = scroll.querySelector('table')
        const cells = [...table.querySelectorAll('th, td')]
        return {
          dialogWidth: document.querySelector('[role=dialog]').getBoundingClientRect().width,
          pageWidth: document.documentElement.scrollWidth,
          tableWidth: table.getBoundingClientRect().width,
          scrollWidth: scroll.scrollWidth,
          clientWidth: scroll.clientWidth,
          allCellsNoWrap: cells.every((cell) => getComputedStyle(cell).whiteSpace === 'nowrap'),
          rowHeights: [...table.querySelectorAll('tbody tr')].map(
            (row) => row.getBoundingClientRect().height
          ),
          accountsNotClipped: [...table.querySelectorAll('tbody td:nth-child(3)')].every(
            (cell) => cell.scrollWidth <= cell.clientWidth
          )
        }
      })
      assert.equal(geometry.allCellsNoWrap, true)
      assert.equal(geometry.accountsNotClipped, true)
      assert.ok(
        geometry.rowHeights.every((height) => height <= 44),
        JSON.stringify(geometry)
      )
      assert.ok(geometry.pageWidth <= viewport.width, JSON.stringify(geometry))
      if (viewport.width === 1668) {
        assert.ok(geometry.dialogWidth >= 1500 && geometry.dialogWidth <= 1536)
        assert.ok(geometry.scrollWidth <= geometry.clientWidth, JSON.stringify(geometry))
      } else {
        assert.ok(geometry.scrollWidth > geometry.clientWidth)
        await page.locator('[data-usage-log-scroll]').evaluate((scroll) => {
          const account = scroll.querySelector('tbody td:nth-child(3)')
          scroll.scrollLeft +=
            account.getBoundingClientRect().left - scroll.getBoundingClientRect().left
        })
        assert.ok(
          await page.locator('[data-usage-log-scroll]').evaluate((scroll) => scroll.scrollLeft > 0)
        )
      }
      await screenshot(`usage-log-${viewport.width}-${theme}`)
      result.checks.push({ viewport, theme, ...geometry })
    }
  }

  await page.setViewportSize({ width: 1668, height: 900 })
  await render('light')
  await page.evaluate(() => {
    document.documentElement.dataset.usageLogGoogleAccount = 'second.google@example.com'
  })
  await page.getByRole('button', { name: '刷新用量', exact: true }).click()
  await page
    .getByText('antigravity-cli · 当前：second.google@example.com', { exact: true })
    .waitFor()
  assert.equal(
    await page.getByText('antigravity-cli · recorded.google@example.com', { exact: true }).count(),
    1
  )
  await screenshot('account-refresh')
  result.checks.push({ currentAccountRefreshes: true, recordedAccountPreserved: true })

  await page.evaluate(() => {
    document.documentElement.dataset.usageLogAccountFailure = 'true'
  })
  await page.getByRole('button', { name: '刷新用量', exact: true }).click()
  await page.getByText('当前账号读取失败：Antigravity。', { exact: true }).waitFor()
  assert.equal(
    await page
      .getByText('antigravity-cli · 当前：second.google@example.com', { exact: true })
      .count(),
    0
  )
  assert.equal(await page.getByText('antigravity-cli · 账号未记录', { exact: true }).count(), 1)
  assert.equal(
    await page.getByText('antigravity-cli · recorded.google@example.com', { exact: true }).count(),
    1
  )
  await screenshot('account-read-failure')
  result.checks.push({ accountReadFailureVisible: true, staleCurrentAccountRemoved: true })
  assert.deepEqual(result.errors, [])
  result.passed = true
} catch (error) {
  result.errors.push(error.stack ?? String(error))
  process.exitCode = 1
} finally {
  await cleanup()
}
console.log(JSON.stringify(result, null, 2))
