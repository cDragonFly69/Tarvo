import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = 'docs/reports/assets/2026-12-17-clickable-file-link-deep-blue'
await mkdir(outDir, { recursive: true })
let browser
try {
  const { url } = await ensureFixtureServer()
  browser = await chromium.launch({
    headless: true,
    ...(process.env.TAVRO_FIXTURES_BROWSER
      ? { executablePath: process.env.TAVRO_FIXTURES_BROWSER }
      : { channel: 'chrome' })
  })
  const page = await browser.newPage({
    viewport: { width: 900, height: 600 },
    deviceScaleFactor: 2
  })
  page.on('pageerror', (error) => console.error('pageerror', error.message))
  await page.goto(`${url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  for (const mode of ['light', 'dark']) {
    await page.evaluate(
      (theme) =>
        window.__tavroComponentFixtureHost.render(
          'native-chat/markdown/NativeChatMarkdown:fileLinks',
          theme
        ),
      mode
    )
    await page.waitForFunction(
      () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState),
      undefined,
      { timeout: 60000 }
    )
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.fixtureError),
      undefined
    )
    const frame = page.locator('#component-fixture-frame')
    await page.mouse.move(850, 500)
    await frame.screenshot({ path: `${outDir}/${mode}.png` })
    const links = frame.locator('[data-native-chat-file-link]')
    const allLinks = frame.locator('a,[role=link]')
    console.log(
      mode,
      'links',
      await allLinks.evaluateAll((elements) =>
        elements.map((element) => [
          element.textContent,
          element.getAttribute('href'),
          getComputedStyle(element).textDecorationLine,
          getComputedStyle(element).color
        ])
      )
    )
    assert.equal(await links.count(), 6)
    const webLink = frame.locator('a', { hasText: '开发文档' })
    assert.equal(
      await webLink.evaluate((element) => getComputedStyle(element).textDecorationLine),
      'underline'
    )
    for (const anchor of await links.all()) {
      for (const hover of [false, true]) {
        await (hover ? anchor.hover() : page.mouse.move(850, 500))
        await page.waitForTimeout(200)
        const result = await anchor.evaluate((link) => {
          const target =
            link.querySelector('code') ??
            link.querySelector('[data-antigravity-file-pill] > span:last-child') ??
            link
          const canvas = document.createElement('canvas').getContext('2d')
          const sample = (colors) => {
            canvas.clearRect(0, 0, 1, 1)
            for (const color of colors) {
              canvas.fillStyle = color
              canvas.fillRect(0, 0, 1, 1)
            }
            const [red, green, blue] = Array.from(
              canvas.getImageData(0, 0, 1, 1).data.slice(0, 3),
              (channel) => channel / 255
            ).map((channel) =>
              channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
            )
            return 0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05
          }
          const chain = []
          for (let node = target; node; node = node.parentElement) {
            chain.unshift(node)
          }
          const backgrounds = chain.map((node) => getComputedStyle(node).backgroundColor)
          const background = sample(backgrounds)
          const foreground = sample([...backgrounds, getComputedStyle(target).color])
          return {
            text: target.textContent,
            color: getComputedStyle(target).color,
            anchorDecoration: getComputedStyle(link).textDecorationLine,
            textDecoration: getComputedStyle(target).textDecorationLine,
            contrast: Number(Math.max(background / foreground, foreground / background).toFixed(2))
          }
        })
        console.log(mode, hover ? 'hover' : 'rest', result)
        assert.equal(result.anchorDecoration, 'none')
        assert.equal(result.textDecoration, 'none')
        assert.ok(result.contrast >= 4.5, `${mode} contrast ${result.contrast}`)
        if (!hover) {
          assert.equal(result.color, mode === 'light' ? 'rgb(29, 78, 216)' : 'rgb(96, 165, 250)')
        }
      }
    }
  }
} finally {
  await browser?.close()
  await stopFixtureServer()
}
