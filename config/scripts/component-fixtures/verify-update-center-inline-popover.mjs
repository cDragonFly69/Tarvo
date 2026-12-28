import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = 'docs/reports/assets/2026-12-17-update-center-inline-popover'
await mkdir(outDir, { recursive: true })

const cases = [
  {
    fixture: 'sidebar/chrome/SidebarToolbar:footerUpdateCenterPopover',
    name: 'sidebar-menu-update-popover',
    kind: 'popover',
    trigger: '[data-sidebar-tavro-account-button]',
    viewport: { width: 1280, height: 900 }
  },
  {
    fixture: 'sidebar/chrome/SidebarToolbar:footerUpdateCenterIconPopover',
    name: 'sidebar-icon-update-popover',
    kind: 'popover',
    trigger: '[data-sidebar-update-icon]',
    viewport: { width: 1280, height: 900 }
  },
  {
    fixture: 'settings/general/SettingsHomeTop:updateCenterInline',
    name: 'settings-inline-update-card',
    kind: 'inline',
    viewport: { width: 1280, height: 1400 }
  }
]

const results = []
const { url } = await ensureFixtureServer()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
try {
  for (const entry of cases) {
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: entry.viewport })
      const pageErrors = []
      page.on('pageerror', (error) => pageErrors.push(error.message))
      page.on('console', (message) => {
        if (message.type() === 'error') {
          pageErrors.push(message.text())
        }
      })
      await page.goto(`${url}/fixtures.html?worker=1`)
      await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost), undefined, {
        timeout: 60000
      })
      await page.evaluate(
        ([id, mode]) => window.__tavroComponentFixtureHost.render(id, mode),
        [entry.fixture, theme]
      )
      await page.waitForFunction(
        () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState),
        undefined,
        { timeout: 60000 }
      )
      const renderError = await page.evaluate(
        () => document.documentElement.dataset.fixtureError ?? null
      )
      assert.equal(renderError, null, `${entry.name}/${theme}: ${renderError}`)

      const metrics = await page.evaluate((kind) => {
        const count = (text, needle) => text.split(needle).length - 1
        const rectOf = (element) => {
          if (!element) {
            return null
          }
          const rect = element.getBoundingClientRect()
          return {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            top: Math.round(rect.top),
            right: Math.round(rect.right),
            bottom: Math.round(rect.bottom),
            left: Math.round(rect.left)
          }
        }
        const card = document.querySelector('[data-agent-cli-update-center]')
        const popover = document.querySelector('[data-update-center-popover]')
        const settingsCard = document.querySelector('[data-settings-update-center-card]')
        const fixedFullViewport = [...document.querySelectorAll('body *')].filter((element) => {
          if (getComputedStyle(element).position !== 'fixed') {
            return false
          }
          const rect = element.getBoundingClientRect()
          return (
            rect.left <= 0 &&
            rect.top <= 0 &&
            rect.right >= window.innerWidth &&
            rect.bottom >= window.innerHeight
          )
        })
        const text = card?.textContent ?? ''
        return {
          fixtureState: document.documentElement.dataset.fixtureState,
          card: rectOf(card),
          popover: rectOf(popover),
          settingsCard: rectOf(settingsCard),
          popoverRole: popover?.getAttribute('role') ?? null,
          popoverHasRegionLabel: Boolean(popover?.getAttribute('aria-label')),
          dialogCount: document.querySelectorAll('[role="dialog"]').length,
          dialogOverlayCount: document.querySelectorAll(
            '[data-slot="dialog-overlay"], [data-slot="dialog-content"], [data-slot="dialog-title"]'
          ).length,
          fixedFullViewportCount: fixedFullViewport.length,
          titleCount: count(text, '更新中心'),
          hasCheckButton: text.includes('检查更新'),
          hasLastChecked: text.includes('上次检查'),
          hasViewInSettings: text.includes('设置中查看'),
          hasProducts:
            text.includes('Tavro') &&
            text.includes('Claude Code') &&
            text.includes('Codex CLI') &&
            text.includes('Antigravity CLI'),
          hasVersions: text.includes('v1.5.0') && text.includes('0.128.2'),
          inlineInsideSettingsCard:
            kind === 'inline' ? Boolean(settingsCard?.contains(card)) : null,
          clip: JSON.parse(document.documentElement.dataset.fixtureClip ?? 'null')
        }
      }, entry.kind)

      assert.deepEqual(pageErrors, [], `${entry.name}/${theme}: page errors`)
      assert.equal(metrics.dialogCount, 0, `${entry.name}/${theme}: role=dialog present`)
      assert.equal(metrics.dialogOverlayCount, 0, `${entry.name}/${theme}: dialog overlay present`)
      assert.equal(
        metrics.fixedFullViewportCount,
        0,
        `${entry.name}/${theme}: full-viewport fixed overlay present`
      )
      assert.equal(metrics.titleCount, 1, `${entry.name}/${theme}: duplicate update center title`)
      assert.equal(metrics.hasCheckButton, true, `${entry.name}/${theme}: missing check button`)
      assert.equal(metrics.hasLastChecked, true, `${entry.name}/${theme}: missing last checked`)
      assert.equal(
        metrics.hasViewInSettings,
        true,
        `${entry.name}/${theme}: missing view-in-settings`
      )
      assert.equal(metrics.hasProducts, true, `${entry.name}/${theme}: missing app/CLI products`)
      assert.equal(metrics.hasVersions, true, `${entry.name}/${theme}: missing versions`)
      assert.ok(metrics.card && metrics.card.width > 200, `${entry.name}/${theme}: card missing`)

      if (entry.kind === 'popover') {
        const trigger = await page.evaluate((selector) => {
          const element = document.querySelector(selector)
          if (!element) {
            return null
          }
          const rect = element.getBoundingClientRect()
          return { top: Math.round(rect.top), left: Math.round(rect.left) }
        }, entry.trigger)
        assert.ok(trigger, `${entry.name}/${theme}: trigger missing`)
        assert.ok(metrics.popover, `${entry.name}/${theme}: popover missing`)
        assert.equal(metrics.popoverRole, 'region', `${entry.name}/${theme}: non-modal region role`)
        assert.equal(
          metrics.popoverHasRegionLabel,
          true,
          `${entry.name}/${theme}: missing region label`
        )
        assert.ok(
          metrics.popover.bottom <= trigger.top,
          `${entry.name}/${theme}: popover not anchored above trigger`
        )
        await page.screenshot({
          path: `${outDir}/${entry.name}.${theme}.png`,
          clip: metrics.clip,
          animations: 'disabled'
        })
      } else {
        assert.equal(
          metrics.inlineInsideSettingsCard,
          true,
          `${entry.name}/${theme}: inline card not inside settings card`
        )
        await page.screenshot({
          path: `${outDir}/${entry.name}.${theme}.png`,
          clip: metrics.clip,
          animations: 'disabled'
        })
      }
      results.push({ name: entry.name, theme, ...metrics })
      await page.close()
    }
  }
  await writeFile(
    `${outDir}/verification.json`,
    `${JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2)}\n`
  )
  console.log(`${results.length} checks passed; screenshots written to ${outDir}`)
} finally {
  await browser.close()
  await stopFixtureServer()
}
