import { createServer } from 'vite'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const server = await createServer({
  configFile: 'config/vite.fixtures.config.ts',
  server: { host: '127.0.0.1', port: 0, open: false, hmr: false }
})
try {
  await server.listen()
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.TAVRO_FIXTURES_BROWSER
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2
    })
    await page.goto(`${server.resolvedUrls.local[0]}fixtures.html?worker=1`)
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
    await page.waitForFunction(() => Object.keys(window.counts).length === 3)
    async function sample(name, active) {
      await page.waitForTimeout(200)
      const data = await page.evaluate(async () => {
        const before = { ...window.counts }
        const start = performance.now()
        await new Promise((resolve) => setTimeout(resolve, 1000))
        return {
          ms: performance.now() - start,
          frames: Object.entries(window.counts).map(([key, n]) => n - before[key])
        }
      })
      console.log(name, data)
      assert(data.frames.every((n) => (active ? n > 0 : n === 0)))
    }
    await sample('visible', true)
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
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
