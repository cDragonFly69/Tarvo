import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

assert.equal(process.env.TAVRO_BACKGROUND_LAUNCH, '1')
const server = await createServer({
  configFile: 'config/vite.fixtures.config.ts',
  logLevel: 'error',
  server: { port: 0, host: '127.0.0.1', open: false, hmr: false }
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({ headless: true, channel: 'chrome' })
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(8000)
  const frame = page.locator('#component-fixture-frame')
  const shot = (name) => frame.screenshot({ path: join(import.meta.dirname, `${name}.png`) })
  const render = async (id, theme) => {
    await page.evaluate(
      ([id, theme]) => window.__tavroComponentFixtureHost.render(`native-chat/${id}`, theme),
      [id, theme]
    )
    await page.waitForFunction(() =>
      ['ready', 'error'].includes(document.documentElement.dataset.fixtureState)
    )
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.fixtureError),
      undefined
    )
  }
  const wipe = page.locator('.native-chat-translation-wipe')
  const control = frame.getByRole('button').filter({ hasText: /^译$/ })
  for (const theme of ['light', 'dark']) {
    await page.goto(`${server.resolvedUrls.local[0]}fixtures.html?worker=1`, { timeout: 60000 })
    await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost), undefined, {
      timeout: 60000
    })
    for (const variant of ['agentWorkbench', 'agentWorkbenchNarrow']) {
      await render(`host-access/NativeChatEmptyState:${variant}`, theme)
      const grid = page.locator('.native-chat-heatmap-grid')
      assert.equal(await grid.locator('button').count(), 252)
      assert.ok(await grid.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      assert.equal(await frame.locator('[data-empty-starter-id]:visible').count(), 4)
      await shot((variant === 'agentWorkbench' ? 'empty-' : 'narrow-') + theme)
    }
    await render('messages/rows/NativeChatTranscriptRow:replyTranslation', theme)
    await control.waitFor()
    const oldLayers = frame.locator('[inert][aria-hidden="true"][data-native-chat-find-skip]')
    const baseline = await oldLayers.count()
    await page.evaluate(() => {
      const api = window.api.nativeChatTranslation
      const incoming = api.incoming
      window.requests = []
      api.incoming = async (request) => {
        window.requests.push(request)
        if (window.requests.length === 1) {
          await new Promise((resolve) => {
            window.release = resolve
          })
          throw new Error('翻译服务暂时不可用。')
        }
        return incoming(request)
      }
    })
    await shot(`original-${theme}`)
    await control.click()
    assert.ok(await control.isDisabled())
    await frame
      .getByRole('status')
      .filter({ hasText: /翻译中|Translating/ })
      .waitFor()
    await page.evaluate(() => window.release())
    const retry = frame.getByRole('status').getByRole('button')
    await retry.waitFor()
    if (theme === 'light') {
      await shot('retry')
    }
    await retry.click()
    await wipe.waitFor()
    const metrics = await wipe.evaluate((el) => {
      const animations = el.getAnimations()
      for (const a of animations) {
        a.pause()
        a.currentTime = 450
      }
      const band = getComputedStyle(el, '::after')
      return {
        durations: animations.map((a) => a.effect.getTiming().duration),
        heights: [
          el.lastElementChild.offsetHeight,
          el.offsetHeight,
          el.firstElementChild.offsetHeight
        ],
        width: band.width,
        left: Number.parseFloat(band.left),
        center: el.offsetWidth / 2,
        gradient: band.backgroundImage,
        clip: getComputedStyle(el.firstElementChild).clipPath,
        inert: el.querySelectorAll('[inert][aria-hidden="true"]').length
      }
    })
    console.log(theme, metrics)
    assert.deepEqual(metrics.durations, [900, 900])
    assert.equal(metrics.width, '48px')
    assert.ok(metrics.heights[0] > metrics.heights[1] && metrics.heights[1] > metrics.heights[2])
    assert.match(metrics.gradient, /linear-gradient/)
    assert.ok(Math.abs(metrics.left - metrics.center) < 1)
    assert.match(metrics.clip, /polygon/)
    assert.equal(metrics.inert, 1)
    await shot(`wipe-${theme}`)
    await wipe.evaluate((el) => el.getAnimations().forEach((a) => a.play()))
    await wipe.waitFor({ state: 'detached' })
    assert.match(await frame.innerText(), /保留原有顺序/)
    assert.ok((await frame.textContent()).includes('entry.active'))
    assert.equal(await frame.locator('li').count(), 2)
    await page.mouse.move(0, 0)
    await shot(`translated-${theme}`)
    await control.click()
    await wipe.waitFor()
    await control.click({ force: true })
    await wipe.waitFor({ state: 'detached' })
    assert.match(await frame.innerText(), /筛选活跃条目/)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await control.press('Enter')
    await frame.getByText('Filter active entries', { exact: true }).waitFor()
    assert.equal(await wipe.count(), 0)
    assert.equal(await oldLayers.count(), baseline)
    await control.press('Enter')
    await frame.getByText('筛选活跃条目', { exact: true }).waitFor()
    assert.equal(await wipe.count(), 0)
    const requests = await page.evaluate(() => window.requests)
    assert.equal(requests.length, 2)
    assert.ok(
      requests.every(
        (r) =>
          r.manual &&
          r.itemId === 'answer' &&
          r.sessionId === 'fixture' &&
          r.revision === 1 &&
          !('text' in r)
      )
    )
    await page.evaluate(async () => {
      const { observeNativeChatTranslationState } =
        await import('/src/components/native-chat/translation/native-chat-translation-state.ts')
      const state = await window.api.nativeChatTranslation.state()
      observeNativeChatTranslationState({ ...state, revision: 2, incoming: true })
    })
    await page.waitForFunction(() => window.requests.length === 3)
    await frame.getByText('筛选活跃条目', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.requests[2].manual), undefined)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  }
  assert.deepEqual(errors, [])
  console.log('PASS')
} finally {
  await browser?.close()
  await server.close()
}
