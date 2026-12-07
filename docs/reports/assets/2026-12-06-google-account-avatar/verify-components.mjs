import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'
import {
  ensureFixtureServer,
  stopFixtureServer
} from '../../../../config/scripts/component-fixtures/fixture-server-client.mjs'
import { createFixturePageRunner } from '../../../../config/scripts/component-fixtures/fixture-page-runner.mjs'

const out = import.meta.dirname
const artwork =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="32" fill="#a7c6b3"/><circle cx="32" cy="25" r="12" fill="#f4dfc7"/><path d="M12 64v-8c0-25 40-25 40 0v8" fill="#435b50"/><path d="M19 22c-1-19 29-19 26 4l-9-10-17 6" fill="#343c37"/></svg>'
let server
let browser
const pages = []
const checks = []
try {
  await mkdir(out, { recursive: true })
  await writeFile(path.join(out, 'synthetic-avatar.svg'), artwork)
  server = await ensureFixtureServer({
    onStart: () => console.log('Starting hidden component fixtures')
  })
  browser = await chromium.launch({ headless: true, channel: 'chrome' })
  const wrapped = {
    newContext: async (options) => {
      const context = await browser.newContext(options)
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
  for (const fixture of ['settings', 'sources', 'quota']) {
    for (const theme of ['light', 'dark']) {
      const id = `provider-accounts/GoogleAccountAvatars:${fixture}`
      const shot = await runner.screenshotFixture(id, theme, 2, out)
      assert.equal(shot.error, undefined)
      assert.deepEqual(shot.pageErrors, [])
      const page = pages.at(-1)
      await page.waitForFunction(() =>
        [...document.querySelectorAll('img[src$="/photo"]')].every(
          (img) => img.complete && img.naturalWidth > 0
        )
      )
      const loaded = await page.locator('img[src$="/photo"]').count()
      assert.equal(loaded, 1)
      await page.waitForFunction(() => !document.querySelector('img[src$="/broken"]'))
      const frame = page.locator('#component-fixture-frame')
      await frame.screenshot({ path: shot.path, animations: 'disabled' })
      checks.push({
        fixture,
        theme,
        width: await frame.evaluate((el) => el.clientWidth),
        loadedAvatars: loaded,
        brokenPhotoFallsBack: true,
        screenshot: path.basename(shot.path)
      })
    }
  }
  await writeFile(
    path.join(out, 'component-results.json'),
    `${JSON.stringify({ syntheticData: true, checks }, null, 2)}\n`
  )
  console.log(JSON.stringify(checks, null, 2))
} finally {
  await browser?.close()
  if (server?.started) {
    await stopFixtureServer()
  }
}
