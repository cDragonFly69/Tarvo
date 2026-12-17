import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const dir = 'docs/reports/assets/2026-12-17-fix-account-popover-single-scroll-and-header'
const viewport = { width: 1320, height: 760 }
const results = []
await mkdir(dir, { recursive: true })
const { url } = await ensureFixtureServer()
let browser
try {
  browser = await chromium.launch({ headless: true, channel: 'chrome' })
  for (const language of ['Zh', 'En']) {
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
        ([mode, lang]) =>
          window.__tavroComponentFixtureHost.render(
            `status-bar/BottomBarHarmony:accountScroll${lang}`,
            mode
          ),
        [theme, language]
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
      const view = page.locator('[data-sidebar-account-switch-view]')
      const provider = view.locator('[data-account-provider="antigravity"]')
      const codex = view.locator('[data-account-provider="codex"]')
      if ((await codex.getAttribute('aria-expanded')) === 'true') {
        await codex.click()
      }
      if ((await provider.getAttribute('aria-expanded')) !== 'true') {
        await provider.click()
      }
      await view.locator('[data-sidebar-account-card]').nth(6).waitFor({ timeout: 8000 })
      await view.screenshot({
        path: `${dir}/${language.toLowerCase()}-${theme}.png`,
        animations: 'disabled'
      })
      const metrics = await view.evaluate((root) => {
        const areas = [...root.parentElement.querySelectorAll('*')].filter(
          (el) =>
            ['auto', 'scroll'].includes(getComputedStyle(el).overflowY) &&
            el.scrollHeight > el.clientHeight
        )
        const header = root.firstElementChild
        const bounds = root.getBoundingClientRect()
        const labels = [...header.querySelectorAll('span,button')]
          .filter((el) => el.textContent)
          .map((el) => {
            const rect = el.getBoundingClientRect()
            return {
              text: el.textContent,
              scrollWidth: el.scrollWidth,
              clientWidth: el.clientWidth,
              inside: rect.left >= bounds.left && rect.right <= bounds.right,
              nowrap: getComputedStyle(el).whiteSpace === 'nowrap'
            }
          })
        const top = header.getBoundingClientRect().top
        const list = areas[0]
        if (list) {
          list.scrollTop = list.scrollHeight
        }
        return {
          labels,
          scrollAreas: areas.length,
          cards: root.querySelectorAll('[data-sidebar-account-card]').length,
          headerShift: header.getBoundingClientRect().top - top,
          scrollTop: list?.scrollTop,
          lastVisible:
            [...root.querySelectorAll('[data-sidebar-account-card]')]
              .at(-1)
              ?.getBoundingClientRect().bottom <=
            list?.getBoundingClientRect().bottom + 1
        }
      })
      console.log(language, theme, metrics)
      assert.deepEqual(errors, [])
      assert.equal(metrics.cards, 7)
      assert.equal(metrics.scrollAreas, 1)
      assert.equal(metrics.headerShift, 0)
      assert.ok(metrics.scrollTop > 0 && metrics.lastVisible)
      assert.deepEqual(
        metrics.labels.map((l) => l.text),
        language === 'Zh'
          ? ['切换账号', '添加账号', '刷新']
          : ['Switch Account', 'Add account', 'Refresh']
      )
      assert.ok(
        metrics.labels.every(
          (l) => l.inside && l.nowrap && l.clientWidth > 0 && l.scrollWidth <= l.clientWidth
        )
      )
      const list = view.locator('.overflow-y-auto')
      const before = await list.evaluate((el) => {
        el.scrollTop = 30
        return { height: el.clientHeight, scrollTop: el.scrollTop }
      })
      await codex.click()
      await view.screenshot({
        path: `${dir}/${language.toLowerCase()}-${theme}-multiple.png`,
        animations: 'disabled'
      })
      const after = await list.evaluate((el) => ({
        height: el.clientHeight,
        scrollTop: el.scrollTop
      }))
      assert.deepEqual(after, before)
      assert.equal(await provider.getAttribute('aria-expanded'), 'true')
      assert.equal(await codex.getAttribute('aria-expanded'), 'true')
      assert.equal(await view.locator('[data-sidebar-account-card]').count(), 8)
      await codex.click()
      assert.equal(await provider.getAttribute('aria-expanded'), 'true')
      assert.equal(await view.locator('[data-sidebar-account-card]').count(), 7)
      assert.deepEqual(errors, [])
      results.push({ language, theme, ...metrics, before, after })
      await page.close()
    }
  }
  await writeFile(`${dir}/geometry.json`, `${JSON.stringify({ viewport, results }, null, 2)}\n`)
} finally {
  await browser?.close()
  await stopFixtureServer()
}
