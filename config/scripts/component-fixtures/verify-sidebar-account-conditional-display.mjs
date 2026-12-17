import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const dir = 'docs/reports/assets/2026-12-17-sidebar-account-card-conditional-display'
const viewport = { width: 560, height: 420 }
const fixtures = {
  zero: 'sidebar/chrome/SidebarToolbar:accountCardZeroAccounts',
  withAccount: 'sidebar/chrome/SidebarToolbar:accountCardWithAccount',
  filteredPopover: 'sidebar/chrome/SidebarToolbar:accountCardFilteredPopover'
}
const expectedAddableProviders = [
  'claude',
  'codex',
  'antigravity',
  'opencode-go',
  'minimax',
  'grok',
  'cursor',
  'zcode'
]
const results = []
await mkdir(dir, { recursive: true })
const { url } = await ensureFixtureServer()
let browser
try {
  browser = await chromium.launch({ headless: true, channel: 'chrome' })
  for (const theme of ['light', 'dark']) {
    for (const [kind, fixtureId] of Object.entries(fixtures)) {
      const page = await browser.newPage({ viewport })
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => {
        if (/Maximum update depth|#185|getSnapshot should be cached/.test(message.text())) {
          errors.push(message.text())
        }
        if (message.type() === 'error') {
          errors.push(message.text())
        }
      })
      await page.goto(`${url}/fixtures.html?worker=1`)
      await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost), undefined, {
        timeout: 60000
      })
      await page.evaluate(
        ([id, mode]) => window.__tavroComponentFixtureHost.render(id, mode),
        [fixtureId, theme]
      )
      await page.waitForFunction(() =>
        ['ready', 'error'].includes(document.documentElement.dataset.fixtureState)
      )
      assert.equal(
        await page.evaluate(() => document.documentElement.dataset.fixtureError),
        undefined
      )
      await page.evaluate(() => document.fonts.ready)

      if (kind === 'zero') {
        const metrics = await page.evaluate(() => {
          const row = document.querySelector('[data-sidebar-toolbar-row]')
          const settings = document.querySelector('[data-sidebar-settings-button]')
          const rowStyle = row ? getComputedStyle(row) : null
          const rowRect = row?.getBoundingClientRect()
          return {
            switcherCount: document.querySelectorAll('[data-sidebar-account-switcher]').length,
            toolbarRowDisplay: rowStyle?.display ?? null,
            toolbarRowHeight: rowRect?.height ?? null,
            toolbarRowEmpty: row ? row.childElementCount === 0 : null,
            settingsVisible: Boolean(settings && settings.getBoundingClientRect().height > 0)
          }
        })
        assert.equal(metrics.switcherCount, 0)
        assert.equal(metrics.toolbarRowEmpty, true)
        assert.equal(metrics.toolbarRowDisplay, 'none')
        assert.equal(metrics.toolbarRowHeight, 0)
        assert.equal(metrics.settingsVisible, true)

        await page.locator('#component-fixture-frame').screenshot({
          path: `${dir}/zero-accounts-${theme}.png`,
          animations: 'disabled'
        })

        await page.locator('[data-sidebar-settings-button]').click()
        await page.locator('[data-sidebar-settings-menu]').waitFor({ timeout: 5000 })
        const addRow = page.locator('[data-account-menu-item="add-account"]')
        await addRow.waitFor({ timeout: 5000 })
        assert.equal((await addRow.textContent())?.trim(), '添加账号')
        await page.screenshot({
          path: `${dir}/zero-accounts-menu-${theme}.png`,
          animations: 'disabled'
        })
        await addRow.click()
        await page.waitForFunction(
          () => document.querySelector('[data-sidebar-settings-menu]') === null
        )
        assert.deepEqual(errors, [])
        results.push({ theme, kind, ...metrics })
      } else if (kind === 'withAccount') {
        const metrics = await page.evaluate(() => {
          const trigger = document.querySelector('[data-sidebar-account-switcher]')
          return {
            switcherCount: document.querySelectorAll('[data-sidebar-account-switcher]').length,
            triggerName: trigger?.querySelector('[data-sidebar-account-name]')?.textContent ?? null,
            quotaBars: trigger?.querySelectorAll('[data-sidebar-quota-bar]').length ?? 0,
            triggerHeight: trigger?.getBoundingClientRect().height ?? null
          }
        })
        assert.equal(metrics.switcherCount, 1)
        assert.ok(metrics.triggerName && metrics.triggerName.trim().length > 0)
        assert.ok(metrics.quotaBars >= 1)
        assert.ok(metrics.triggerHeight > 0)

        await page.locator('#component-fixture-frame').screenshot({
          path: `${dir}/with-account-${theme}.png`,
          animations: 'disabled'
        })

        await page.locator('[data-sidebar-account-switcher]').click()
        await page.locator('[data-sidebar-account-switch-view]').waitFor({ timeout: 5000 })
        const popover = await page.evaluate(() => ({
          headers: [...document.querySelectorAll('[data-account-provider]')].map((el) =>
            el.getAttribute('data-account-provider')
          ),
          cards: document.querySelectorAll('[data-sidebar-account-card]').length
        }))
        assert.deepEqual(popover.headers, ['codex'])
        assert.equal(popover.cards, 1)
        assert.deepEqual(errors, [])
        results.push({ theme, kind, ...metrics, popover })
      } else {
        const view = page.locator('[data-sidebar-account-switch-view]')
        await view.waitFor({ timeout: 5000 })
        const initial = await page.evaluate(() => {
          const root = document.querySelector('[data-sidebar-account-switch-view]')
          return {
            headers: [...root.querySelectorAll('[data-account-provider]')].map((el) =>
              el.getAttribute('data-account-provider')
            ),
            cards: root.querySelectorAll('[data-sidebar-account-card]').length,
            claudeHeader: root.querySelector('[data-account-provider="claude"]') !== null,
            emptyNotices: root.querySelectorAll('[data-sidebar-account-empty]').length
          }
        })
        assert.deepEqual(initial.headers, ['codex'])
        assert.equal(initial.cards, 1)
        assert.equal(initial.claudeHeader, false)
        assert.equal(initial.emptyNotices, 0)
        await view.screenshot({
          path: `${dir}/popover-filtered-${theme}.png`,
          animations: 'disabled'
        })

        const addButton = view.locator('button[aria-label="添加账号"]')
        await addButton.click()
        const chooser = view.locator('[data-sidebar-account-add-providers]')
        await chooser.waitFor({ timeout: 5000 })
        const options = await view.evaluate((root) =>
          [...root.querySelectorAll('[data-add-account-provider]')].map((el) => ({
            provider: el.getAttribute('data-add-account-provider'),
            label: el.getAttribute('aria-label')
          }))
        )
        assert.deepEqual(
          options.map((option) => option.provider),
          expectedAddableProviders
        )
        assert.ok(
          options.every(
            (option) => option.label?.includes('添加') && option.label?.includes('账号')
          )
        )
        await view.screenshot({
          path: `${dir}/popover-add-account-${theme}.png`,
          animations: 'disabled'
        })
        assert.deepEqual(errors, [])
        results.push({
          theme,
          kind,
          ...initial,
          addProviders: options.map((option) => option.provider)
        })
      }
      await page.close()
    }
  }
  for (const row of results) {
    console.log(row.theme, row.kind, JSON.stringify(row))
  }
  await writeFile(`${dir}/geometry.json`, `${JSON.stringify({ viewport, results }, null, 2)}\n`)
} finally {
  await browser?.close()
  await stopFixtureServer()
}
