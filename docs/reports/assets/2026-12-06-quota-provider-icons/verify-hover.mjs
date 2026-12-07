import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'
import {
  ensureFixtureServer,
  stopFixtureServer
} from '../../../../config/scripts/component-fixtures/fixture-server-client.mjs'
import { createFixturePageRunner } from '../../../../config/scripts/component-fixtures/fixture-page-runner.mjs'

const out = import.meta.dirname
const artwork = await readFile(
  new URL('../2026-12-06-google-account-avatar/synthetic-avatar.svg', import.meta.url),
  'utf8'
)
const checks = []
const pages = []
let server
let browser
try {
  server = await ensureFixtureServer()
  browser = await chromium.launch({ headless: true, channel: 'chrome' })
  const wrapped = {
    newContext: async (options) => {
      const context = await browser.newContext({ ...options, reducedMotion: 'reduce' })
      await context.route('https://lh3.googleusercontent.com/tavro-fixture/**', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'image/svg+xml',
          body: route.request().url().endsWith('/photo') ? artwork : 'invalid image'
        })
      )
      context.on('page', (page) => pages.push(page))
      return context
    }
  }
  const runner = createFixturePageRunner(server.url, Promise.resolve(wrapped))
  for (const fixture of ['quotaHover', 'quotaHoverHorizontal']) {
    for (const theme of ['light', 'dark']) {
      const shot = await runner.screenshotFixture(
        `provider-accounts/GoogleAccountAvatars:${fixture}`,
        theme,
        2,
        out
      )
      assert.equal(shot.error, undefined)
      const page = pages.at(-1)
      await page.mouse.move(0, 0)
      const rings = page.locator('[data-provider-quota-ring]')
      assert.equal(await rings.count(), 2)
      assert.equal(await rings.locator('img[src*="tavro-fixture"]').count(), 0)
      assert.equal(await page.locator('img[src*="tavro-fixture"]').count(), 0)
      const google = page.locator('[data-provider-quota-ring="antigravity"]')
      const gpt = page.locator('[data-provider-quota-ring="codex"]')
      assert.equal(await google.locator('img').count(), 1)
      await google.locator('img').evaluate((image) => image.decode())
      assert.equal(await gpt.locator('svg[viewBox="0 0 24 24"] path').count(), 1)

      for (const provider of ['antigravity', 'codex']) {
        const ring = page.locator(`[data-provider-quota-ring="${provider}"]`)
        await ring.hover()
        const card = page.locator('[data-slot="hover-card-content"]')
        await card.waitFor({ state: 'visible' })
        const photo = card.locator('img[src$="/photo"]')
        await photo.waitFor({ state: 'visible' })
        await page.waitForFunction(() => {
          const image = document.querySelector(
            '[data-slot="hover-card-content"] img[src$="/photo"]'
          )
          return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
        })
        assert.equal(await rings.locator('img[src*="tavro-fixture"]').count(), 0)
        const frameBounds = await page.locator('[data-provider-quota-ring-rail]').boundingBox()
        const cardBounds = await card.boundingBox()
        assert.ok(frameBounds && cardBounds)
        const x = Math.floor(Math.min(frameBounds.x, cardBounds.x))
        const y = Math.floor(Math.min(frameBounds.y, cardBounds.y))
        const clip = {
          x,
          y,
          width: Math.ceil(
            Math.max(frameBounds.x + frameBounds.width, cardBounds.x + cardBounds.width) - x
          ),
          height: Math.ceil(
            Math.max(frameBounds.y + frameBounds.height, cardBounds.y + cardBounds.height) - y
          )
        }
        const screenshot = `${fixture}.${provider}.${theme}.png`
        await page.screenshot({ path: path.join(out, screenshot), clip, animations: 'disabled' })
        await page.mouse.move(0, 0)
        await card.waitFor({ state: 'hidden' })
        assert.equal(await page.locator('img[src*="tavro-fixture"]').count(), 0)
        assert.deepEqual(shot.pageErrors, [])
        checks.push({
          fixture,
          theme,
          provider,
          brandOutside: true,
          avatarInsideOnly: true,
          closesAfterLeave: true,
          clip,
          screenshot
        })
      }
    }
  }
} finally {
  await browser?.close()
  if (server?.started) {
    await stopFixtureServer()
  }
}
const receipt = {
  syntheticData: true,
  viewport: { width: 1280, height: 900 },
  deviceScaleFactor: 2,
  checks,
  browserClosed: true,
  ownedFixtureServerClosed: true
}
await writeFile(path.join(out, 'hover-results.json'), `${JSON.stringify(receipt, null, 2)}\n`)
console.log(
  JSON.stringify({ passed: checks.length, browserClosed: true, ownedFixtureServerClosed: true })
)
