import { writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = 'docs/reports/assets/2026-12-16-wave4-sidebar-footer-spacing'
const fixturePrefix = 'sidebar/chrome/SidebarToolbar'
const fixtures = [
  'footerDefault',
  'footerNormalSignedIn',
  'footerLowSignedOut',
  'footerExhaustedSignedIn',
  'footerUpdateSignedIn',
  'quotaRings',
  'footerSettingsMenu',
  'footerNormalSignedInMenu',
  'footerLowSignedOutMenu',
  'footerEnglishSignedInMenu',
  'footerEnglishLowSignedOut'
]
const { url } = await ensureFixtureServer()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const results = []
try {
  const page = await browser.newPage({ viewport: { width: 520, height: 640 } })
  await page.goto(`${url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  for (const theme of ['light', 'dark']) {
    for (const fixture of fixtures) {
      await page.evaluate(
        ([id, mode]) => window.__tavroComponentFixtureHost.render(id, mode),
        [`${fixturePrefix}:${fixture}`, theme]
      )
      await page.waitForFunction(
        () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState),
        undefined,
        { timeout: 60000 }
      )
      const metrics = await page.evaluate(() => {
        const round = (value) => Math.round(value * 100) / 100
        const frame = document.getElementById('component-fixture-frame')
        const shell = frame.querySelector('[data-sidebar-content-shell]')
        const toolbar = frame.querySelector('[data-sidebar-toolbar]')
        const rings = frame.querySelectorAll('[data-sidebar-account-switcher]')
        const settingsRow = frame.querySelector('[data-sidebar-settings-row]')
        const accountButton = frame.querySelector('[data-sidebar-tavro-account-button]')
        const accountAvatar = accountButton?.querySelector('.rounded-full')
        const accountLabel = frame.querySelector('[data-sidebar-tavro-account-label]')
        const update = frame.querySelector('[data-sidebar-update-icon]')
        const box = (element) => {
          if (!element) {
            return null
          }
          const rect = element.getBoundingClientRect()
          return {
            x: round(rect.x),
            y: round(rect.y),
            width: round(rect.width),
            height: round(rect.height),
            right: round(rect.right),
            bottom: round(rect.bottom)
          }
        }
        const textClipped = (element) =>
          element ? element.scrollWidth > element.clientWidth + 1 : false
        const accountStyle = accountButton ? getComputedStyle(accountButton) : null
        const accountLabelStyle = accountLabel ? getComputedStyle(accountLabel) : null
        const settingsRowBox = box(settingsRow)
        const accountButtonBox = box(accountButton)
        const accountAvatarBox = box(accountAvatar)
        const updateBox = box(update)
        const popover = document.querySelector(
          '[data-sidebar-settings-menu], [data-sidebar-account-menu]'
        )
        const popoverBox = box(popover)
        const shellBox = box(shell)
        const toolbarBox = box(toolbar)
        return {
          error: document.documentElement.dataset.fixtureError ?? null,
          rings: Array.from(rings, box),
          gear: box(frame.querySelector('[data-sidebar-settings-button]')),
          settingsMenu: Boolean(popover?.hasAttribute('data-sidebar-settings-menu')),
          hasUpdate: Boolean(update),
          openMenu: Boolean(popover),
          shell: shellBox,
          toolbar: {
            box: toolbarBox,
            paddingTop: round(Number.parseFloat(getComputedStyle(toolbar).paddingTop)),
            paddingBottom: round(Number.parseFloat(getComputedStyle(toolbar).paddingBottom)),
            horizontalOverflow: toolbar.scrollWidth > toolbar.clientWidth + 1
          },
          settings: {
            rowBox: settingsRowBox,
            buttonBox: accountButtonBox,
            rowGap: getComputedStyle(settingsRow ?? toolbar).columnGap,
            paddingLeft: round(Number.parseFloat(accountStyle?.paddingLeft ?? '0')),
            paddingTop: round(Number.parseFloat(accountStyle?.paddingTop ?? '0')),
            paddingBottom: round(Number.parseFloat(accountStyle?.paddingBottom ?? '0')),
            avatar: accountAvatarBox,
            labelFontSize: accountLabelStyle?.fontSize ?? null,
            labelClipped: textClipped(accountLabel),
            update: updateBox,
            updateCentered:
              updateBox && accountButtonBox
                ? Math.abs(
                    updateBox.y +
                      updateBox.height / 2 -
                      (accountButtonBox.y + accountButtonBox.height / 2)
                  ) <= 1.5
                : null,
            horizontalOverflow: Array.from(settingsRow.children).some((child) => {
              const bounds = box(child)
              return bounds.x < settingsRowBox.x || bounds.right > settingsRowBox.right
            })
          },
          shellHorizontalOverflow: shell.scrollWidth > shell.clientWidth + 1,
          footerWithinShell:
            toolbarBox && shellBox
              ? toolbarBox.bottom <= shellBox.bottom + 0.6 && toolbarBox.x >= shellBox.x - 0.6
              : null,
          popoverWithinViewport: popoverBox
            ? popoverBox.x >= 0 &&
              popoverBox.right <= window.innerWidth &&
              popoverBox.y >= 0 &&
              popoverBox.bottom <= window.innerHeight
            : null,
          bodyOverflow: document.body.scrollWidth > window.innerWidth + 1
        }
      })
      assert.equal(metrics.error, null, `${theme}/${fixture}: render error`)
      assert.equal(
        metrics.toolbar.horizontalOverflow,
        false,
        `${theme}/${fixture}: toolbar overflow`
      )
      assert.equal(metrics.shellHorizontalOverflow, false, `${theme}/${fixture}: shell overflow`)
      assert.equal(metrics.gear.width, 36)
      assert.equal(metrics.gear.height, 36)
      assert.equal(metrics.gear.right, metrics.settings.rowBox.right)
      assert.equal(metrics.settingsMenu, fixture === 'footerSettingsMenu')
      assert.equal(metrics.openMenu, fixture.endsWith('Menu'))
      for (const ring of metrics.rings) {
        assert.equal(ring.width, 24)
        assert.equal(ring.height, 24)
        assert.ok(ring.x >= metrics.settings.buttonBox.right + 4)
        assert.ok(ring.right <= (metrics.settings.update?.x ?? metrics.gear.x))
      }
      assert.equal(
        metrics.settings.horizontalOverflow,
        false,
        `${theme}/${fixture}: settings overflow`
      )
      assert.equal(
        metrics.settings.labelClipped,
        false,
        `${theme}/${fixture}: settings label clipped`
      )
      assert.equal(metrics.footerWithinShell, true, `${theme}/${fixture}: footer outside shell`)
      assert.equal(metrics.bodyOverflow, false, `${theme}/${fixture}: body overflow`)
      if (metrics.openMenu) {
        assert.equal(
          metrics.popoverWithinViewport,
          true,
          `${theme}/${fixture}: popover outside viewport`
        )
      }
      assert.ok(metrics.settings.rowBox.height >= 38, `${theme}/${fixture}: settings row height`)
      assert.equal(
        metrics.settings.labelFontSize,
        '13px',
        `${theme}/${fixture}: settings label font`
      )
      assert.ok(
        metrics.settings.avatar.width >= 24 && metrics.settings.avatar.width <= 26,
        `${theme}/${fixture}: settings avatar`
      )
      if (metrics.hasUpdate) {
        assert.equal(
          metrics.settings.updateCentered,
          true,
          `${theme}/${fixture}: update icon centered`
        )
        assert.ok(metrics.settings.update.width >= 28, `${theme}/${fixture}: update target size`)
      }
      results.push({ theme, fixture, ...metrics })
    }
  }
  await writeFile(
    `${outDir}/geometry-check.json`,
    `${JSON.stringify({ viewport: { width: 520, height: 640 }, fixtures, results }, null, 2)}\n`
  )
  console.log(`${results.length} theme/fixture geometry checks passed`)
} finally {
  await browser.close()
  await stopFixtureServer()
}
