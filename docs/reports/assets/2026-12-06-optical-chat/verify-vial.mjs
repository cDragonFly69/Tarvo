import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const evidence = import.meta.dirname
const record = { passed: false, checks: [], errors: [] }
let browser
let server
try {
  server = await createServer({
    configFile: resolve('config/vite.fixtures.config.ts'),
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, open: false }
  })
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 720, height: 560 } })
  page.on('pageerror', (e) => record.errors.push(e.message))
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  for (const theme of ['light', 'dark']) {
    await page.evaluate(
      (theme) =>
        window.__tavroComponentFixtureHost.render(
          'native-chat/usage/NativeChatOptical:optical',
          theme
        ),
      theme
    )
    await page.waitForFunction(() => document.documentElement.dataset.fixtureState === 'ready')
    const levels = await page.locator('.native-chat-context-vial').evaluateAll((nodes) =>
      nodes.map((n) => {
        const liquid = n.querySelector('.native-chat-context-vial-liquid')
        const chamber = n.querySelector('.native-chat-context-vial-chamber')
        return {
          fill: n.style.getPropertyValue('--context-vial-fill'),
          ratio: liquid.getBoundingClientRect().height / chamber.getBoundingClientRect().height,
          wave: getComputedStyle(n.querySelector('.native-chat-context-vial-wave')).display
        }
      })
    )
    assert.deepEqual(
      levels.map((n) => n.fill),
      ['0%', '42%', '94%', '100%']
    )
    for (const n of levels) {
      assert.ok(Math.abs(n.ratio - Number.parseFloat(n.fill) / 100) < 0.01)
    }
    assert.equal(levels[0].wave, 'none')
    assert.equal(levels[3].wave, 'none')
    const wave = page
      .locator('[data-native-chat-context-usage="42"] .native-chat-context-vial-wave')
      .first()
    assert.equal(await wave.evaluate((n) => getComputedStyle(n).animationName), 'none')
    await page.locator('[data-native-chat-context-usage="42"]').hover()
    assert.equal(
      await wave.evaluate((n) => getComputedStyle(n).animationName),
      'context-vial-slosh'
    )
    await page.screenshot({ path: join(evidence, `vial-hover-${theme}.png`) })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await wave.evaluate((n) => getComputedStyle(n).animationName), 'none')
    assert.equal(
      await page
        .locator('.native-chat-context-vial-liquid')
        .first()
        .evaluate((n) => getComputedStyle(n).transitionDuration),
      '0s'
    )
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.mouse.move(700, 540)
    record.checks.push({
      theme,
      levels,
      idle: 'no animation',
      hover: 'wave animation',
      reducedMotion: 'no animation or transition'
    })
  }
  assert.deepEqual(record.errors, [])
  record.passed = true
} catch (error) {
  record.errors.push(error.stack)
  process.exitCode = 1
} finally {
  await browser?.close()
  await server?.close()
  Object.assign(record, { browserClosed: true, serverClosed: true })
  await writeFile(join(evidence, 'vial-interaction.json'), `${JSON.stringify(record, null, 2)}\n`)
}
console.log(JSON.stringify(record))
