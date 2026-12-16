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
  'footerNormalSignedInMenu',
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
        const row = frame.querySelector('[data-sidebar-toolbar-row]')
        const trigger = frame.querySelector('[data-sidebar-account-switcher]')
        const avatar = trigger?.querySelector('[aria-hidden].rounded-full')
        const name = trigger?.querySelector('[data-sidebar-account-name]')
        const nameColumn = name?.parentElement
        const barsRoot = trigger?.querySelector('[data-sidebar-quota-bars]')
        const bars = Array.from(trigger?.querySelectorAll('[data-sidebar-quota-bar]') ?? [])
        const settingsRow = frame.querySelector('[data-sidebar-settings-row]')
        const settingsButton = frame.querySelector('[data-sidebar-settings-button]')
        const settingsAvatar = settingsButton?.querySelector('.rounded-full')
        const settingsLabel = frame.querySelector('[data-sidebar-tavro-account-label]')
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
        const barDetails = bars.map((bar) => {
          const label = bar.querySelector('[data-sidebar-quota-label]')
          const track = bar.querySelector('[data-sidebar-quota-track]')
          const percent = bar.querySelector('[data-sidebar-quota-percent]')
          return {
            window: bar.getAttribute('data-sidebar-quota-bar'),
            row: box(bar),
            track: box(track),
            label: box(label),
            percent: box(percent),
            fontSize: label ? getComputedStyle(label).fontSize : null,
            clipped: textClipped(label) || textClipped(percent)
          }
        })
        const triggerStyle = trigger ? getComputedStyle(trigger) : null
        const settingsStyle = settingsButton ? getComputedStyle(settingsButton) : null
        const nameStyle = name ? getComputedStyle(name) : null
        const settingsLabelStyle = settingsLabel ? getComputedStyle(settingsLabel) : null
        const rowBox = box(row)
        const settingsRowBox = box(settingsRow)
        const triggerBox = box(trigger)
        const settingsButtonBox = box(settingsButton)
        const avatarBox = box(avatar)
        const nameBox = box(name)
        const barsBox = box(barsRoot)
        const settingsAvatarBox = box(settingsAvatar)
        const updateBox = box(update)
        const popover = document.querySelector(
          '[data-sidebar-settings-menu], [data-sidebar-account-switch-view]'
        )
        const popoverBox = box(popover)
        const shellBox = box(shell)
        const toolbarBox = box(toolbar)
        return {
          error: document.documentElement.dataset.fixtureError ?? null,
          hasQuota: bars.length > 0,
          hasUpdate: Boolean(update),
          openMenu: Boolean(popover),
          shell: shellBox,
          toolbar: {
            box: toolbarBox,
            paddingTop: round(Number.parseFloat(getComputedStyle(toolbar).paddingTop)),
            paddingBottom: round(Number.parseFloat(getComputedStyle(toolbar).paddingBottom)),
            horizontalOverflow: toolbar.scrollWidth > toolbar.clientWidth + 1
          },
          account: {
            box: triggerBox,
            paddingLeft: round(Number.parseFloat(triggerStyle?.paddingLeft ?? '0')),
            paddingTop: round(Number.parseFloat(triggerStyle?.paddingTop ?? '0')),
            paddingBottom: round(Number.parseFloat(triggerStyle?.paddingBottom ?? '0')),
            avatar: avatarBox,
            name: nameBox,
            nameFontSize: nameStyle?.fontSize ?? null,
            nameLineHeight: nameStyle?.lineHeight ?? null,
            nameClipped: textClipped(name),
            bars: barsBox,
            nameToBarsGap: nameBox && barsBox ? round(barsBox.y - nameBox.bottom) : null,
            columnGap: nameColumn ? getComputedStyle(nameColumn).rowGap : null,
            barsGap: getComputedStyle(barsRoot ?? trigger)?.rowGap ?? null,
            barGapPx:
              barDetails.length > 1 ? round(barDetails[1].row.y - barDetails[0].row.bottom) : null,
            trackHeight: barDetails[0]?.track?.height ?? null,
            quotaFontSize: barDetails[0]?.fontSize ?? null,
            barClipped: barDetails.some((bar) => bar.clipped),
            horizontalOverflow: trigger.scrollWidth > trigger.clientWidth + 1,
            barDetails
          },
          settings: {
            rowBox: settingsRowBox,
            buttonBox: settingsButtonBox,
            rowGap: getComputedStyle(settingsRow ?? toolbar).columnGap,
            paddingLeft: round(Number.parseFloat(settingsStyle?.paddingLeft ?? '0')),
            paddingTop: round(Number.parseFloat(settingsStyle?.paddingTop ?? '0')),
            paddingBottom: round(Number.parseFloat(settingsStyle?.paddingBottom ?? '0')),
            avatar: settingsAvatarBox,
            labelFontSize: settingsLabelStyle?.fontSize ?? null,
            labelClipped: textClipped(settingsLabel),
            update: updateBox,
            updateCentered:
              updateBox && settingsButtonBox
                ? Math.abs(
                    updateBox.y +
                      updateBox.height / 2 -
                      (settingsButtonBox.y + settingsButtonBox.height / 2)
                  ) <= 1.5
                : null,
            horizontalOverflow: settingsRow
              ? settingsRow.scrollWidth > settingsRow.clientWidth + 1
              : false
          },
          blockGap: rowBox && settingsRowBox ? round(settingsRowBox.y - rowBox.bottom) : null,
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
      assert.equal(
        metrics.account.horizontalOverflow,
        false,
        `${theme}/${fixture}: account overflow`
      )
      assert.equal(
        metrics.settings.horizontalOverflow,
        false,
        `${theme}/${fixture}: settings overflow`
      )
      assert.equal(metrics.account.nameClipped, false, `${theme}/${fixture}: name clipped`)
      assert.equal(metrics.account.barClipped, false, `${theme}/${fixture}: quota clipped`)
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
      assert.ok(metrics.blockGap >= 8, `${theme}/${fixture}: block gap ${metrics.blockGap}`)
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
      assert.equal(metrics.account.nameFontSize, '13px', `${theme}/${fixture}: account name font`)
      assert.ok(
        metrics.account.avatar.width >= 26 && metrics.account.avatar.width <= 28,
        `${theme}/${fixture}: account avatar`
      )
      if (metrics.hasQuota) {
        assert.ok(metrics.account.nameToBarsGap >= 5.5, `${theme}/${fixture}: name-to-bars gap`)
        assert.ok(metrics.account.barGapPx >= 5.5, `${theme}/${fixture}: bar gap`)
        assert.ok(
          metrics.account.trackHeight >= 4.5 && metrics.account.trackHeight <= 5,
          `${theme}/${fixture}: track height`
        )
        assert.equal(metrics.account.quotaFontSize, '11px', `${theme}/${fixture}: quota font`)
      }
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
