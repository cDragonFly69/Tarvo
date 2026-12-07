import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'

const evidence = import.meta.dirname
const root = resolve(evidence, '../../../..')
const production = process.argv.includes('--production')
const artifact = production ? 'production' : 'development'
const result = {
  environment:
    'Real renderer composer, editor, draft store, message projection and virtual transcript; synthetic history and host responses. No Electron, accounts or live model calls.',
  build: artifact,
  viewport: { width: 1280, height: 900 },
  historyRows: 8192,
  hostStageDelayMs: 350,
  checks: [],
  errors: [],
  passed: false,
  browserClosed: false,
  serverClosed: false
}
let browser
let server
let closeServer
let cleanupPromise
const cleanup = () =>
  (cleanupPromise ??= (async () => {
    await browser?.close()
    result.browserClosed = true
    await closeServer?.()
    result.serverClosed = true
    writeFileSync(
      join(evidence, `${artifact}-interaction-results.json`),
      `${JSON.stringify(result, null, 2)}\n`
    )
  })())
process.once('SIGTERM', () => {
  result.errors.push('Verification timed out')
  void cleanup().then(() => process.exit(1))
})
try {
  if (production) {
    server = await preview({
      configFile: join(root, 'config/vite.fixtures.config.ts'),
      build: { outDir: join(root, '.cache/fixtures/chat-interaction-production') },
      preview: { host: '127.0.0.1', port: 0, open: false }
    })
    closeServer = () =>
      new Promise((resolve, reject) => {
        server.httpServer.close((error) => (error ? reject(error) : resolve()))
        server.httpServer.closeAllConnections()
      })
  } else {
    server = await createServer({
      configFile: join(root, 'config/vite.fixtures.config.ts'),
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, open: false, hmr: false }
    })
    closeServer = () => server.close()
    await server.listen()
  }
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({
    viewport: result.viewport,
    locale: 'zh-CN',
    serviceWorkers: 'block'
  })
  page.setDefaultTimeout(15000)
  page.on('pageerror', (error) => result.errors.push(error.message))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  )
  await page.goto(`${origin}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  const render = async (id, theme) => {
    await page.evaluate(({ id, theme }) => window.__tavroComponentFixtureHost.render(id, theme), {
      id,
      theme
    })
    await page.waitForFunction(() =>
      ['ready', 'error'].includes(document.documentElement.dataset.fixtureState)
    )
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.fixtureError ?? null),
      null
    )
  }
  const paint = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
  for (const theme of ['light', 'dark']) {
    await render('native-chat/NativeChatConversationFlow:delayed', theme)
    await paint()
    const editor = page.locator('[contenteditable="true"]').first()
    await editor.fill('请整理这段对话。')
    const primary = page.locator('[data-composer-action-state]').last()
    const originalBounds = await primary.boundingBox()
    await page.evaluate(() => {
      window.__chatMeasureCleanup?.()
      const measured = { events: [], longTasks: [], states: [] }
      window.__chatInteraction = measured
      const abort = new AbortController()
      const observer = new PerformanceObserver((list) =>
        measured.longTasks.push(...list.getEntries().map((entry) => entry.duration))
      )
      observer.observe({ type: 'longtask' })
      for (const type of ['click', 'input']) {
        document.addEventListener(
          type,
          () => {
            const at = performance.now()
            requestAnimationFrame(() =>
              measured.events.push({ type, paintMs: performance.now() - at })
            )
          },
          { capture: true, signal: abort.signal }
        )
      }
      const mutations = new MutationObserver(() => {
        const action = document.querySelector('[data-composer-action-state]')
        const state = action?.getAttribute('data-composer-action-state')
        if (measured.states.at(-1)?.state !== state) {
          measured.states.push({ state, at: performance.now() })
        }
      })
      mutations.observe(document.body, {
        subtree: true,
        attributes: true,
        childList: true,
        attributeFilter: ['data-composer-action-state']
      })
      window.__chatMeasureCleanup = () => {
        abort.abort()
        observer.disconnect()
        mutations.disconnect()
      }
    })
    await primary.click()
    await page.waitForFunction(
      () => document.querySelector('[data-flow-calls]')?.getAttribute('data-flow-calls') === '1'
    )
    assert.equal((await editor.innerText()).trim(), '')
    await editor.fill('发送期间继续写下一条草稿')
    await page.waitForFunction(
      () =>
        document.querySelector('[data-flow-working]')?.getAttribute('data-flow-working') === 'true'
    )
    assert.equal(await editor.innerText(), '发送期间继续写下一条草稿')
    await editor.fill('')
    await page.locator('[data-composer-action-state="stop"]').click()
    assert.equal(await primary.getAttribute('data-composer-action-state'), 'stopping')
    assert.equal(await primary.isDisabled(), true)
    assert.equal(await primary.locator('.loading-spinner').count(), 0)
    await page.waitForFunction(
      () =>
        document.querySelector('[data-flow-working]')?.getAttribute('data-flow-working') === 'false'
    )
    assert.equal(await primary.getAttribute('data-composer-action-state'), 'stopping')
    await page.waitForFunction(() =>
      document.querySelector('[data-composer-action-state="resume"]')
    )
    await editor.fill('暂停后保留的草稿')
    await page.locator('[data-composer-action-state="resume"]').click()
    assert.equal(await primary.getAttribute('data-composer-action-state'), 'resuming')
    await page.waitForFunction(() =>
      document.querySelector('[data-composer-action-state="resuming"] .loading-spinner')
    )
    await paint()
    assert.equal(await primary.getAttribute('data-composer-action-state'), 'resuming')
    assert.equal(await editor.innerText(), '暂停后保留的草稿')
    await page.waitForFunction(
      () =>
        document.querySelector('[data-flow-working]')?.getAttribute('data-flow-working') === 'true'
    )
    assert.equal(await page.locator('[data-flow-calls]').getAttribute('data-flow-calls'), '2')
    assert.equal(await editor.innerText(), '暂停后保留的草稿')
    await editor.fill('')
    const finalBounds = await primary.boundingBox()
    assert.equal(finalBounds.width, originalBounds.width)
    assert.equal(finalBounds.height, originalBounds.height)
    assert.ok(Math.abs(finalBounds.x - originalBounds.x) < 1)
    for (let index = 0; index < 8; index++) {
      await page.getByRole('button', { name: '更新流式回复', exact: true }).click()
      await editor.pressSequentially('可', { delay: 0 })
    }
    assert.equal(await editor.innerText(), '可'.repeat(8))
    await paint()
    const scroller = page.locator('[data-native-chat-scroll]')
    await scroller.hover()
    await page.mouse.wheel(0, -500)
    await page.waitForFunction(() => document.querySelector('[data-native-chat-jump-latest]'))
    await paint()
    const readingAt = await scroller.evaluate((element) => element.scrollTop)
    await page.getByRole('button', { name: '更新流式回复', exact: true }).click()
    await paint()
    assert.ok(Math.abs((await scroller.evaluate((element) => element.scrollTop)) - readingAt) < 2)
    await page.locator('[data-native-chat-jump-latest]').click()
    await paint()
    await page.screenshot({ path: join(evidence, `${artifact}-conversation-${theme}.png`) })
    result.checks.push({
      theme,
      passed: true,
      stableButtonBounds: true,
      draftPreserved: true,
      readerPositionPreserved: true,
      sends: 2,
      timings: await page.evaluate(() => window.__chatInteraction)
    })
  }
  await render('native-chat/composer/controls/NativeChatPauseResume:pausedWithDraft', 'light')
  await page.locator('[data-composer-action-state="resume"]').click()
  await page.waitForTimeout(75)
  assert.equal(await page.locator('[data-composer-action-state] .loading-spinner').count(), 0)
  await page.locator('[data-fixture-accept]').click()
  assert.equal(await page.locator('[data-composer-action-state="resuming"]').count(), 0)
  result.checks.push({ fastContinuation: true, spinnerFlashed: false })
  for (const variant of ['recordedBeforeTurn', 'refused', 'unconfirmedThenRefused', 'accepted']) {
    await render(`native-chat/composer/controls/NativeChatPauseResume:${variant}`, 'light')
    result.checks.push({ variant, passed: true })
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await render('native-chat/composer/controls/NativeChatPauseResume:pending', 'dark')
  await page.waitForFunction(() => document.querySelector('.lucide-hourglass'))
  assert.equal(await page.locator('.loading-spinner').isVisible(), false)
  await page.screenshot({ path: join(evidence, `${artifact}-continue-reduced-motion.png`) })
  result.checks.push({ reducedMotion: true, staticHourglass: true })
  assert.deepEqual(result.errors, [])
  result.passed = true
} catch (error) {
  result.errors.push(error.stack ?? String(error))
  process.exitCode = 1
} finally {
  await cleanup()
}
console.log(
  JSON.stringify({
    passed: result.passed,
    checks: result.checks.length,
    errors: result.errors,
    browserClosed: result.browserClosed,
    serverClosed: result.serverClosed
  })
)
