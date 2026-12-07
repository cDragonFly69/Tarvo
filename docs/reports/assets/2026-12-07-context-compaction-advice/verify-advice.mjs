import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const evidence = import.meta.dirname
const root = resolve(evidence, '../../../..')
const result = {
  environment:
    'Real advice hook and composer notices; synthetic context facts and controlled command replies. No model requests.',
  checks: [],
  errors: [],
  passed: false,
  browserClosed: false,
  serverClosed: false
}
let browser
let server
let cleanupPromise
const cleanup = () =>
  (cleanupPromise ??= (async () => {
    await browser?.close()
    result.browserClosed = true
    await server?.close()
    result.serverClosed = true
    writeFileSync(
      join(evidence, 'interaction-results.json'),
      `${JSON.stringify(result, null, 2)}\n`
    )
  })())
process.once('SIGTERM', () => {
  result.errors.push('Verification timed out')
  void cleanup().then(() => process.exit(1))
})

try {
  server = await createServer({
    configFile: join(root, 'config/vite.fixtures.config.ts'),
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false }
  })
  await server.listen()
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' })
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (error) => result.errors.push(error.message))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  )
  await page.goto(`${origin}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  const paint = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
  const patch = async (value) => {
    await page.evaluate((value) => window.__tavroCompactionFixture.patch(value), value)
    await paint()
  }
  const render = async (theme) => {
    await page.evaluate(
      (theme) =>
        window.__tavroComponentFixtureHost.render(
          'native-chat/usage/NativeChatCompactionAdvice:interactive',
          theme
        ),
      theme
    )
    await page.waitForFunction(() =>
      ['ready', 'error'].includes(document.documentElement.dataset.fixtureState)
    )
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.fixtureError ?? null),
      null
    )
    await page.waitForFunction(() => Boolean(window.__tavroCompactionFixture))
    await page.locator('#component-fixture-frame').evaluate((frame) => {
      frame.style.width = '100%'
    })
  }
  const notice = page.locator('li[data-notice-kind]')
  const check = async (name, text) => {
    if (text === null) {
      assert.equal(await notice.count(), 0, name)
    } else {
      assert.ok((await notice.innerText()).includes(text), name)
    }
    result.checks.push(name)
  }
  const usage = {
    usedTokens: 150_000,
    windowTokens: 200_000,
    autoCompactAtTokens: 180_000,
    percentage: 75,
    capturedAt: 20,
    estimated: false,
    categories: []
  }
  let serial = 0
  const fresh = (value = {}) =>
    patch({
      session: `fixture-${++serial}`,
      epoch: 'fixture-epoch',
      model: 'fixture-model',
      remote: null,
      available: true,
      instructions: true,
      usage,
      previousTokens: null,
      compactedAt: null,
      mounted: true,
      ...value
    })

  await page.setViewportSize({ width: 720, height: 500 })
  await render('light')
  await check('provider threshold without reducing capacity', '83%')
  await page.getByRole('button', { name: '暂不', exact: true }).click()
  await check('not now hides advice', null)
  await patch({ mounted: false })
  await patch({ mounted: true })
  await check('dismissal survives pane remount', null)
  await patch({ usage: { ...usage, usedTokens: 167_999, capturedAt: 25 } })
  await check('new reading below meaningful growth stays dismissed', null)
  await patch({ usage: { ...usage, usedTokens: 168_000, capturedAt: 26 } })
  await check('ten percent boundary growth reopens advice', '93%')
  await page.getByRole('button', { name: '暂不', exact: true }).click()
  await patch({ usage: { ...usage, usedTokens: 171_000, capturedAt: 27 } })
  await check('critical band reopens advice', '95%')

  await fresh()
  await page.getByRole('button', { name: '暂不', exact: true }).click()
  await patch({ remote: 'fixture-remote' })
  await check('remote host has separate dismissal', '83%')
  await patch({ remote: null })
  await check('local dismissal retained after host switch', null)
  await patch({ model: 'another-model' })
  await check('model has separate dismissal', '83%')
  await patch({ model: 'fixture-model', epoch: 'new-epoch' })
  await check('journal epoch has separate dismissal', '83%')
  await fresh({ usage: null })
  await check('unknown usage stays hidden', null)
  await fresh({ available: false })
  await check('busy or unsupported command stays hidden', null)
  await fresh({
    usage: { ...usage, usedTokens: 170_000, autoCompactAtTokens: undefined, estimated: true }
  })
  await check('estimate clearly labelled and window used without invented threshold', '估算')
  await fresh({ usage: { ...usage, usedTokens: 120_000 }, previousTokens: 40_000 })
  await check('recent request growth predicts next boundary', '增长较快')

  await fresh({ compactedAt: 35 })
  await check('official compaction invalidates older context reading', null)
  await patch({ usage: { ...usage, capturedAt: 40 } })
  await check('new provider reading after compaction can be evaluated', '83%')

  await fresh()
  await page.evaluate(() => {
    window.__savedAdviceAction = window.__tavroCompactionFixture.action
  })
  await patch({ available: false })
  await page.evaluate(() => window.__savedAdviceAction())
  assert.equal(await page.evaluate(() => window.__tavroCompactionFixture.requests.length), 0)
  result.checks.push('old click handler rechecks latest admission')
  await patch({ available: true })
  await page.evaluate(() => {
    const action = window.__tavroCompactionFixture.action
    action()
    action()
  })
  await paint()
  await check('pending feedback shown', '正在压缩')
  assert.equal(await page.getByRole('button', { name: '压缩', exact: true }).isDisabled(), true)
  await patch({ mounted: false })
  await patch({ mounted: true })
  assert.equal(await page.evaluate(() => window.__tavroCompactionFixture.requests.length), 1)
  result.checks.push('double click and remount produce only one command')
  await page.evaluate(() =>
    window.__tavroCompactionFixture.settle({ accepted: false, error: '压缩未获确认，请重试。' })
  )
  await page.getByRole('button', { name: '重试', exact: true }).waitFor()
  await check('command failure remains visible', '压缩未获确认')
  await page.screenshot({ path: join(evidence, 'failure-light.png') })
  await page.getByRole('button', { name: '重试', exact: true }).click()
  assert.equal(await page.evaluate(() => window.__tavroCompactionFixture.requests.length), 2)
  assert.ok(
    await page.evaluate(() =>
      window.__tavroCompactionFixture.requests.every(
        (request) =>
          request.command === 'compact' && request.instructions.includes('unfinished work')
      )
    )
  )
  await page.evaluate(() => window.__tavroCompactionFixture.settle({ accepted: true, error: null }))
  await paint()
  await check('accepted command hides reminder without fabricating savings', null)

  await fresh({ instructions: false })
  await page.getByRole('button', { name: '压缩', exact: true }).click()
  assert.equal(
    await page.evaluate(() => window.__tavroCompactionFixture.requests.at(-1).instructions),
    undefined
  )
  await fresh()
  await page.evaluate(() =>
    window.__tavroCompactionFixture.settle({ accepted: false, error: 'Old session failure' })
  )
  await paint()
  await check('late response does not replace another session advice', '83%')
  result.checks.push('agents without instructions receive bare compact command')

  for (const width of [720, 390]) {
    await page.setViewportSize({ width, height: 500 })
    for (const theme of ['light', 'dark']) {
      await render(theme)
      await fresh()
      await page.screenshot({ path: join(evidence, `advice-${width}-${theme}.png`) })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.equal(await page.getByRole('button', { name: '压缩', exact: true }).isEnabled(), true)
      result.checks.push(`${width}px ${theme} layout fits viewport`)
    }
  }
  assert.deepEqual(result.errors, [])
  result.passed = true
} catch (error) {
  result.errors.push(error.stack ?? String(error))
  process.exitCode = 1
} finally {
  await cleanup()
}
console.log(JSON.stringify(result, null, 2))
