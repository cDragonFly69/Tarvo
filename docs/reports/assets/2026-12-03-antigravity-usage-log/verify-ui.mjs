import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const evidence = import.meta.dirname
const { url: origin } = JSON.parse(readFileSync('.cache/fixtures/server.json', 'utf8'))
const result = { passed: false, checks: [], errors: [], missingResources: [], browserClosed: false }
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--disable-background-networking']
})
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai'
  })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => result.errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() === 404) {
      result.missingResources.push(r.url())
    }
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/favicon.ico') {
      return route.fulfill({ status: 204, body: '' })
    }
    return url.origin === origin ? route.continue() : route.abort()
  })
  await page.goto(`${origin}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  const render = async (id) => {
    await page.evaluate((id) => window.__tavroComponentFixtureHost.render(id, 'light'), id)
    await page.waitForFunction(() => document.documentElement.dataset.fixtureState === 'ready')
  }
  await render('stats/UsageLogPane:updating')
  await page.locator('tbody tr').nth(1).waitFor()
  assert.equal(await page.locator('tbody tr').count(), 2)
  assert.ok((await page.locator('tbody').innerText()).includes('未上报'))
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 3, undefined, {
    timeout: 12000
  })
  assert.ok((await page.locator('tbody').innerText()).includes('60'))
  await page.screenshot({ path: join(evidence, 'screenshots/log-after-update.png') })
  result.checks.push(
    'new runtime record appears without manually refreshing; unknown fields remain unreported'
  )
  await render('stats/UsageLogPane:failure')
  await page.getByRole('alert').waitFor()
  assert.equal(await page.locator('tbody tr').count(), 1)
  result.checks.push('provider failure retains successful provider records and surfaces error')
  await render('stats/t3-code/T3UsageModal:antigravityTokens')
  await page.locator('[data-slot="t3-usage-overview"]').waitFor()
  assert.ok((await page.locator('body').innerText()).includes('Antigravity'))
  result.checks.push('Antigravity joins token overview')
  await page.evaluate(async () => {
    const { useAppStore } = await import('/src/store/index.ts')
    const state = useAppStore.getState()
    const patch = {}
    for (const prefix of ['codex', 'claude', 'openCode', 'muse']) {
      patch[`${prefix}UsageSummary`] = null
      patch[`${prefix}UsageDaily`] = []
      patch[`${prefix}UsageHourly`] = []
      patch[`${prefix}UsageModelBreakdown`] = []
      patch[`${prefix}UsageScanState`] = {
        ...state[`${prefix}UsageScanState`],
        enabled: false,
        hasAnyCodexData: false,
        hasAnyClaudeData: false,
        hasAnyOpenCodeData: false,
        hasAnyMuseData: false
      }
    }
    patch.antigravityUsageSummary = {
      ...state.antigravityUsageSummary,
      inputTokens: 0,
      cachedInputTokens: 0,
      cacheWriteInputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      measuredUsageEvents: 0,
      missingUsageEvents: 12
    }
    patch.antigravityUsageDaily = []
    useAppStore.setState(patch)
  })
  await page.waitForFunction(() => !document.querySelector('[data-slot="t3-usage-overview"]'))
  assert.match(await page.locator('body').innerText(), /12.*Antigravity.*未上报/)
  result.checks.push(
    'unknown-only Antigravity usage shows missing record count, never a fabricated zero total'
  )
  await page.evaluate(async () => {
    const { useAppStore } = await import('/src/store/index.ts')
    const state = useAppStore.getState()
    useAppStore.setState({
      antigravityUsageSummary: {
        ...state.antigravityUsageSummary,
        inputTokens: 130,
        cachedInputTokens: 30,
        cacheWriteInputTokens: 10,
        outputTokens: 5,
        totalTokens: 135,
        measuredUsageEvents: 1,
        missingUsageEvents: 0
      }
    })
    window.dispatchEvent(new CustomEvent('tavro:open-t3-usage-modal', { detail: { tab: 'cost' } }))
  })
  await page.waitForFunction(() => document.body.innerText.includes('费用未上报'))
  assert.ok(!(await page.locator('body').innerText()).includes('US$0.00'))
  result.checks.push('known tokens without cost are marked unpriced, never displayed as $0')
  await page.screenshot({ path: join(evidence, 'screenshots/antigravity-unpriced.png') })
  await page.evaluate(async () => {
    const { useAppStore } = await import('/src/store/index.ts')
    const state = useAppStore.getState()
    useAppStore.setState({
      antigravityUsageScanState: { ...state.antigravityUsageScanState, enabled: false }
    })
    window.dispatchEvent(new CustomEvent('tavro:open-t3-usage-modal', { detail: { tab: 'log' } }))
  })
  await page.getByRole('button', { name: /启用 Antigravity/ }).waitFor()
  result.checks.push('tracking can be enabled directly from usage log tab')
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.missingResources, [])
  result.passed = true
} finally {
  await browser.close()
  result.browserClosed = true
  writeFileSync(join(evidence, 'verification/ui.json'), `${JSON.stringify(result, null, 2)}\n`)
}
console.log(JSON.stringify(result))
