import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = 'docs/reports/assets/2026-12-16-wave4-gemini-composer-floating-polish'
const { url } = await ensureFixtureServer()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const result = { viewport: { width: 1280, height: 900 }, samples: [] }
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(`${url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  await page.evaluate(() => {
    window.counts = {}
    const proto = CanvasRenderingContext2D.prototype
    const clear = proto.clearRect
    proto.clearRect = function (...args) {
      const key = this.canvas.dataset.thinkingMotion
      if (key) {
        window.counts[key] = (window.counts[key] ?? 0) + 1
      }
      return clear.apply(this, args)
    }
    return window.__tavroComponentFixtureHost.render(
      'native-chat/messages/reasoning/NativeChatTurnActivityLine:providers',
      'dark'
    )
  })
  await page.waitForFunction(
    () => document.documentElement.dataset.fixtureState === 'ready',
    undefined,
    { timeout: 60000 }
  )
  const dom = await page.evaluate(() => {
    window.counts = {}
    const proto = CanvasRenderingContext2D.prototype
    const clear = proto.clearRect
    proto.clearRect = function (...args) {
      const key = this.canvas.dataset.thinkingMotion
      if (key) {
        window.counts[key] = (window.counts[key] ?? 0) + 1
      }
      return clear.apply(this, args)
    }
    const rows = [...document.querySelectorAll('[data-native-chat-thinking]')]
    return rows.map((row) => ({
      style: row.getAttribute('data-native-chat-thinking'),
      canvas: Boolean(row.querySelector('canvas[data-thinking-motion]')),
      sparkles: Boolean(row.querySelector('.lucide-sparkles')),
      shimmer: Boolean(row.querySelector('[data-task-working-shimmer]'))
    }))
  })
  const gemini = dom.find((row) => row.style === 'gemini')
  assert.ok(gemini, 'gemini activity row must exist')
  assert.equal(gemini.canvas, false)
  assert.equal(gemini.sparkles, true)
  assert.equal(gemini.shimmer, true)
  for (const style of ['gpt', 'grok', 'claude']) {
    const row = dom.find((entry) => entry.style === style)
    assert.ok(row, `${style} activity row must exist`)
    assert.equal(row.canvas, true)
    assert.equal(row.sparkles, false)
  }
  async function sample(name, active) {
    await page.waitForTimeout(150)
    const data = await page.evaluate(async () => {
      const before = { ...window.counts }
      const start = performance.now()
      await new Promise((resolve) => setTimeout(resolve, 1000))
      return {
        ms: Math.round((performance.now() - start) * 10) / 10,
        frames: Object.fromEntries(
          Object.entries(window.counts).map(([key, count]) => [key, count - before[key]])
        )
      }
    })
    assert.ok(Object.values(data.frames).every((count) => (active ? count > 0 : count === 0)))
    result.samples.push({ name, ...data })
  }
  await sample('visible', true)
  assert.deepEqual(Object.keys(await page.evaluate(() => window.counts)).sort(), [
    'claude',
    'gpt',
    'grok'
  ])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await sample('reduced', false)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await sample('resumed', true)
  await page.locator('canvas[data-thinking-motion]').evaluateAll((nodes) =>
    nodes.forEach((node) => {
      node.style.transform = 'translateY(2000px)'
    })
  )
  await sample('offscreen', false)
  await mkdir(outDir, { recursive: true })
  await writeFile(`${outDir}/thinking-motion.json`, `${JSON.stringify(result, null, 2)}\n`)
  console.log(JSON.stringify(result))
} finally {
  await browser.close()
  await stopFixtureServer()
}
