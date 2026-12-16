import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const dir = 'docs/reports/assets/2026-12-16-account-popover-and-composer-align'
const viewport = { width: 1320, height: 760 }
const results = []
await mkdir(dir, { recursive: true })
const { url } = await ensureFixtureServer()
let browser
try {
  browser = await chromium.launch({ headless: true, channel: 'chrome' })
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (/Maximum update depth|#185|getSnapshot should be cached/.test(msg.text())) {
        errors.push(msg.text())
      }
    })
    await page.goto(`${url}/fixtures.html?worker=1`)
    await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost), undefined, {
      timeout: 60000
    })
    await page.evaluate(
      (mode) =>
        window.__tavroComponentFixtureHost.render(
          'status-bar/BottomBarHarmony:accountAlignment',
          mode
        ),
      theme
    )
    await page.waitForFunction(() =>
      ['ready', 'error'].includes(document.documentElement.dataset.fixtureState)
    )
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.fixtureError),
      undefined
    )
    await page.locator('[data-sidebar-account-switcher]').click({ timeout: 8000 })
    await page.locator('[data-account-quota-label]').first().waitFor({ timeout: 8000 })
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: `${dir}/${theme}.png`, animations: 'disabled' })
    const metrics = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect()
      const center = (selector) => {
        const r = rect(selector)
        return r.top + r.height / 2
      }
      const labels = [...document.querySelectorAll('[data-account-quota-label]')].map((el) => ({
        text: el.textContent,
        overflow:
          el.scrollWidth > el.clientWidth ||
          el.nextElementSibling.scrollWidth > el.nextElementSibling.clientWidth ||
          el.nextElementSibling.getBoundingClientRect().top !== el.getBoundingClientRect().top
      }))
      return {
        arrow: center('[data-sidebar-account-switch-indicator]'),
        bars: center('[data-sidebar-quota-bars]'),
        chat: rect('.native-chat-composer-card').bottom,
        comment: rect('[data-native-chat-composer-scope^="bot-item-comment"]').bottom,
        statusHeight: rect('[data-tavro-status-bar]').height,
        labels
      }
    })
    const narrow = await page.evaluate(() => {
      const column = document.querySelector('.right-sidebar-column')
      column.style.width = '300px'
      const status = column.querySelector('[data-tavro-status-bar]')
      return {
        comment: column.querySelector('[data-native-chat-composer-scope]').getBoundingClientRect()
          .bottom,
        statusHeight: status.getBoundingClientRect().height,
        clipped: [...status.querySelectorAll('button')].some(
          (button) => button.getBoundingClientRect().height > status.clientHeight
        )
      }
    })
    console.log(theme, metrics, narrow, errors)
    assert.equal(metrics.statusHeight, 24)
    assert.equal(narrow.statusHeight, 24)
    assert.equal(narrow.clipped, false)
    assert.ok(Math.abs(metrics.chat - narrow.comment) <= 2)
    assert.deepEqual(errors, [])
    assert.ok(Math.abs(metrics.arrow - metrics.bars) <= 2)
    assert.ok(Math.abs(metrics.chat - metrics.comment) <= 2)
    assert.ok(
      metrics.labels.length >= 3 &&
        metrics.labels.every((l) => !l.overflow && !/…|\.\.\./.test(l.text))
    )
    assert.ok(metrics.labels.some((l) => l.text.includes('Gemini')))
    results.push({ theme, ...metrics, narrow })
    await page.close()
  }
  await writeFile(`${dir}/geometry.json`, `${JSON.stringify({ viewport, results }, null, 2)}\n`)
} finally {
  await browser?.close()
  await stopFixtureServer()
}
