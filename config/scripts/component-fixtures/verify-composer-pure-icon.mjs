import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = 'docs/reports/assets/2026-12-16-composer-pure-icon-and-footer-fix'
const fixturePrefix = 'native-chat/composer/controls/NativeChatComposerLayout'
const { url } = await ensureFixtureServer()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const results = []
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(`${url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  for (const theme of ['light', 'dark']) {
    for (const surface of ['zhClosed', 'zhOpen', 'zhNarrow']) {
      await page.evaluate(
        ([id, mode]) => window.__tavroComponentFixtureHost.render(id, mode),
        [`${fixturePrefix}:${surface}`, theme]
      )
      await page.waitForFunction(
        () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState),
        undefined,
        { timeout: 60000 }
      )
      const metrics = await page.evaluate(() => {
        const round = (value) => Math.round(value * 100) / 100
        const frame = document.getElementById('component-fixture-frame')
        const footer = frame.querySelector('[data-composer-workspace-footer]')
        const gutter = frame.querySelector('.native-chat-composer-gutter')
        const card = frame.querySelector('[data-native-chat-dock-pinned]')
        const host = frame.querySelector('[data-composer-field]')
        const translation = frame.querySelector('[data-composer-control="translation"] button')
        const permission = frame.querySelector('[data-composer-control="permissions"] button')
        const attach = frame.querySelector('[data-composer-control="attach"]')
        const model = frame.querySelector('[data-composer-control="model"]')
        const trailing = permission.closest('[data-composer-control]').parentElement
        const frameBox = frame.getBoundingClientRect()
        const footerBox = footer.getBoundingClientRect()
        const gutterBox = gutter.getBoundingClientRect()
        const cardBox = card.getBoundingClientRect()
        const style = getComputedStyle(footer)
        let ancestorClip = null
        for (
          let node = footer.parentElement;
          node && node !== frame && node !== document.body;
          node = node.parentElement
        ) {
          const overflow = getComputedStyle(node).overflowY
          if (
            ['hidden', 'clip', 'scroll', 'auto'].includes(overflow) &&
            node.getBoundingClientRect().bottom < footerBox.bottom - 0.6
          ) {
            ancestorClip = `${node.tagName.toLowerCase()}:${overflow}`
            break
          }
        }
        return {
          error: document.documentElement.dataset.fixtureError ?? null,
          footer: {
            topGapFromCard: round(footerBox.top - cardBox.bottom),
            height: round(footerBox.height),
            paddingTop: round(Number.parseFloat(style.paddingTop)),
            paddingBottom: round(Number.parseFloat(style.paddingBottom)),
            bottomGapToGutter: round(gutterBox.bottom - footerBox.bottom),
            bottomWithinGutter: footerBox.bottom <= gutterBox.bottom + 0.6,
            bottomWithinFrame: footerBox.bottom <= frameBox.bottom + 0.6,
            bottomWithinViewport: footerBox.bottom <= window.innerHeight + 0.6,
            overflowY: style.overflowY,
            ancestorClip,
            scrollWidth: footer.scrollWidth,
            clientWidth: footer.clientWidth
          },
          translation: {
            width: round(translation.getBoundingClientRect().width),
            text: translation.textContent ?? '',
            pressed: translation.getAttribute('aria-pressed'),
            color: getComputedStyle(translation).color,
            active: translation.dataset.active ?? null
          },
          permission: {
            width: round(permission.getBoundingClientRect().width),
            height: round(permission.getBoundingClientRect().height),
            text: permission.textContent ?? '',
            svgCount: permission.querySelectorAll('svg').length,
            background: getComputedStyle(permission).backgroundColor,
            borderTopWidth: getComputedStyle(permission).borderTopWidth
          },
          modelPlacement: {
            immediatelyAfterAttach: attach.nextElementSibling === model,
            leadingGroup: attach.parentElement === model.parentElement,
            inTrailingGroup: trailing.contains(model)
          },
          overflow: {
            hostScrollWidth: host.scrollWidth,
            hostClientWidth: host.clientWidth,
            compact: Boolean(host.querySelector('[data-compact="true"]'))
          }
        }
      })
      assert.equal(metrics.error, null)
      assert.equal(metrics.footer.bottomWithinGutter, true)
      assert.equal(metrics.footer.bottomWithinFrame, true)
      assert.equal(metrics.footer.bottomWithinViewport, true)
      assert.equal(metrics.footer.ancestorClip, null)
      assert.ok(metrics.footer.paddingTop >= 5.4)
      assert.ok(metrics.footer.paddingBottom >= 7.4)
      assert.ok(metrics.footer.height >= 27.4)
      assert.ok(metrics.footer.scrollWidth <= metrics.footer.clientWidth + 1)
      assert.equal(metrics.translation.width, 30)
      assert.equal(metrics.translation.text, '')
      assert.equal(metrics.permission.width, 30)
      assert.equal(metrics.permission.height, 30)
      assert.equal(metrics.permission.text, '')
      assert.equal(metrics.permission.svgCount, 1)
      assert.equal(metrics.permission.background, 'rgba(0, 0, 0, 0)')
      assert.equal(metrics.permission.borderTopWidth, '0px')
      assert.equal(metrics.modelPlacement.immediatelyAfterAttach, true)
      assert.equal(metrics.modelPlacement.leadingGroup, true)
      assert.equal(metrics.modelPlacement.inTrailingGroup, false)
      assert.ok(metrics.overflow.hostScrollWidth <= metrics.overflow.hostClientWidth + 1)
      results.push({ theme, surface, ...metrics })
    }
    const [closed, open] = results.filter((row) => row.theme === theme)
    assert.equal(open.translation.width, closed.translation.width)
    assert.equal(open.translation.pressed, 'true')
    assert.notEqual(open.translation.color, closed.translation.color)
    assert.equal(
      results.find((row) => row.theme === theme && row.surface === 'zhNarrow').overflow.compact,
      true
    )
  }
  await mkdir(outDir, { recursive: true })
  await writeFile(
    `${outDir}/geometry.json`,
    `${JSON.stringify({ viewport: { width: 1280, height: 900 }, results }, null, 2)}\n`
  )
  console.log('6 layout runs passed geometry assertions; translation width delta: 0px')
} finally {
  await browser.close()
  await stopFixtureServer()
}
