import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const dir = 'docs/reports/assets/2026-12-17-account-popover-expand-all-no-squash'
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
      await page.locator('[data-sidebar-account-card]').first().waitFor({ timeout: 8000 })
      await page.evaluate(() => document.fonts.ready)

      const view = page.locator('[data-sidebar-account-switch-view]')
      await view.screenshot({
        path: `${dir}/${language.toLowerCase()}-${theme}.png`,
        animations: 'disabled'
      })

      const readState = () =>
        view.evaluate((root) => {
          const popover = root.closest('[data-slot="popover-content"]') ?? root.parentElement
          const allInPopover = [...popover.querySelectorAll('*')]
          const scrollAreas = allInPopover.filter((el) =>
            ['auto', 'scroll'].includes(getComputedStyle(el).overflowY)
          )
          const headers = [...root.querySelectorAll('[data-account-provider]')].map((el) => ({
            provider: el.getAttribute('data-account-provider'),
            expanded: el.getAttribute('aria-expanded'),
            top: el.getBoundingClientRect().top,
            bottom: el.getBoundingClientRect().bottom
          }))
          const sections = [...root.querySelectorAll('section')].map((el) => {
            const rect = el.getBoundingClientRect()
            return {
              provider: el
                .querySelector('[data-account-provider]')
                ?.getAttribute('data-account-provider'),
              flexShrink: getComputedStyle(el).flexShrink,
              top: rect.top,
              bottom: rect.bottom,
              height: rect.height
            }
          })
          const lists = [...root.querySelectorAll('[data-sidebar-account-list]')].map((el) => ({
            flexShrink: getComputedStyle(el).flexShrink,
            count: Number(el.getAttribute('data-account-list-count'))
          }))
          const cards = [...root.querySelectorAll('[data-sidebar-account-card]')].map((el) => {
            const rect = el.getBoundingClientRect()
            return {
              id: el.getAttribute('data-sidebar-account-card'),
              provider:
                el
                  .closest('section')
                  ?.querySelector('[data-account-provider]')
                  ?.getAttribute('data-account-provider') ?? null,
              flexShrink: getComputedStyle(el).flexShrink,
              top: rect.top,
              bottom: rect.bottom,
              height: rect.height,
              scrollHeight: el.scrollHeight,
              clientHeight: el.clientHeight
            }
          })
          const scroller = scrollAreas.find(
            (el) => el.scrollHeight > el.clientHeight && root.contains(el) && el !== root
          )
          const scrollerInfo = scroller
            ? {
                display: getComputedStyle(scroller).display,
                flexDirection: getComputedStyle(scroller).flexDirection,
                overflowY: getComputedStyle(scroller).overflowY,
                clientHeight: scroller.clientHeight,
                scrollHeight: scroller.scrollHeight,
                scrollTop: scroller.scrollTop
              }
            : null
          return {
            headers,
            sections,
            lists,
            cards,
            scrollAreaCount: scrollAreas.length,
            scroller: scrollerInfo,
            nestedScrollAreas: scrollAreas.filter((el) => el !== scroller && root.contains(el))
              .length
          }
        })

      const initial = await readState()
      const headerState = Object.fromEntries(
        initial.headers.map((header) => [header.provider, header.expanded])
      )
      assert.ok(initial.headers.length >= 2)
      assert.equal(headerState.codex, 'true')
      assert.equal(headerState.antigravity, 'true')
      assert.ok(initial.headers.every((header) => header.expanded === 'true'))

      const codexCards = initial.cards.filter((card) => card.provider === 'codex')
      const antigravityCards = initial.cards.filter((card) => card.provider === 'antigravity')
      assert.ok(codexCards.length >= 1)
      assert.equal(antigravityCards.length, 7)
      assert.equal(initial.scrollAreaCount, 1)
      assert.equal(initial.nestedScrollAreas, 0)
      assert.ok(initial.scroller)
      assert.equal(initial.scroller.overflowY, 'auto')
      assert.equal(initial.scroller.display, 'flex')
      assert.equal(initial.scroller.flexDirection, 'column')
      assert.ok(initial.scroller.scrollHeight > initial.scroller.clientHeight)

      const cardHeights = initial.cards.map((card) => card.height)
      const minCardHeight = Math.min(...cardHeights)
      const maxCardHeight = Math.max(...cardHeights)
      assert.ok(minCardHeight >= 48, `card squeezed to ${minCardHeight}px`)
      for (const card of initial.cards) {
        assert.ok(
          card.scrollHeight <= card.clientHeight + 1,
          `card ${card.id} clipped: scrollHeight ${card.scrollHeight} > clientHeight ${card.clientHeight}`
        )
      }
      for (const item of [
        ...initial.cards,
        ...initial.sections.map((s) => ({ ...s, id: s.provider }))
      ]) {
        assert.equal(item.flexShrink, '0')
      }
      assert.ok(initial.lists.every((list) => list.flexShrink === '0'))

      const codexSection = initial.sections.find((section) => section.provider === 'codex')
      const antigravitySection = initial.sections.find(
        (section) => section.provider === 'antigravity'
      )
      assert.ok(codexSection && antigravitySection)
      assert.ok(
        antigravitySection.top >= codexSection.bottom - 0.5 ||
          codexSection.top >= antigravitySection.bottom - 0.5
      )

      const codexHeader = view.locator('[data-account-provider="codex"]')
      await codexHeader.click()
      const collapsed = await readState()
      assert.equal(
        collapsed.headers.find((header) => header.provider === 'codex')?.expanded,
        'false'
      )
      assert.equal(
        collapsed.headers.find((header) => header.provider === 'antigravity')?.expanded,
        'true'
      )
      assert.equal(collapsed.cards.filter((card) => card.provider === 'codex').length, 0)
      assert.equal(collapsed.cards.filter((card) => card.provider === 'antigravity').length, 7)
      const collapsedCodexSection = collapsed.sections.find(
        (section) => section.provider === 'codex'
      )
      const antigravityTopCollapsed = collapsed.sections.find(
        (section) => section.provider === 'antigravity'
      ).top
      const antigravityTopExpanded = antigravitySection.top
      const collapsedShift = antigravityTopExpanded - antigravityTopCollapsed
      assert.ok(collapsedShift > 40, 'collapsing Codex did not let Antigravity move up naturally')
      assert.ok(
        Math.abs(collapsedShift - (codexSection.height - collapsedCodexSection.height)) <= 1,
        'Antigravity movement did not match the Codex list height change'
      )

      await codexHeader.click()
      const reexpanded = await readState()
      assert.equal(
        reexpanded.headers.find((header) => header.provider === 'codex')?.expanded,
        'true'
      )
      assert.deepEqual(
        reexpanded.cards.map((card) => card.id),
        initial.cards.map((card) => card.id)
      )

      const scrollMetrics = await view.evaluate((root) => {
        const scroller = [...root.querySelectorAll('*')].find(
          (el) =>
            ['auto', 'scroll'].includes(getComputedStyle(el).overflowY) &&
            el.scrollHeight > el.clientHeight
        )
        const headerTop = root.firstElementChild.getBoundingClientRect().top
        scroller.scrollTop = scroller.scrollHeight
        const lastCard = [...root.querySelectorAll('[data-sidebar-account-card]')].at(-1)
        return {
          scrollTop: scroller.scrollTop,
          scrollHeight: scroller.scrollHeight,
          clientHeight: scroller.clientHeight,
          headerShift: root.firstElementChild.getBoundingClientRect().top - headerTop,
          lastVisible:
            lastCard.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().bottom + 1
        }
      })
      assert.ok(scrollMetrics.scrollTop > 0)
      assert.ok(scrollMetrics.scrollHeight > scrollMetrics.clientHeight)
      assert.equal(scrollMetrics.headerShift, 0)
      assert.equal(scrollMetrics.lastVisible, true)
      assert.deepEqual(errors, [])

      const metrics = {
        language,
        theme,
        headers: headerState,
        scrollAreaCount: initial.scrollAreaCount,
        nestedScrollAreas: initial.nestedScrollAreas,
        scroller: initial.scroller,
        cardCount: initial.cards.length,
        codexCardCount: codexCards.length,
        antigravityCardCount: antigravityCards.length,
        cardHeights: {
          min: minCardHeight,
          max: maxCardHeight,
          noClipping: initial.cards.every((card) => card.scrollHeight <= card.clientHeight + 1),
          byProvider: {
            codex: codexCards.map((card) => card.height),
            antigravity: antigravityCards.map((card) => card.height)
          }
        },
        antigravityShiftOnCodexCollapse: collapsedShift,
        scrollMetrics
      }
      console.log(language, theme, JSON.stringify(metrics))
      results.push(metrics)
      await page.close()
    }
  }
  await writeFile(`${dir}/geometry.json`, `${JSON.stringify({ viewport, results }, null, 2)}\n`)
} finally {
  await browser?.close()
  await stopFixtureServer()
}
