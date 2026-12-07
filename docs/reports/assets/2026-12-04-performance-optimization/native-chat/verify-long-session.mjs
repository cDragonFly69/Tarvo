import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'

const evidence = import.meta.dirname
const root = resolve(evidence, '../../../../..')
const production = process.argv.includes('--production')
const artifact = production ? 'long-session-production' : 'long-session'
const result = {
  passed: false,
  viewport: { width: 1280, height: 900 },
  rows: 8192,
  environment: `Isolated Vite component fixture, Chrome headless, React ${production ? 'production build via Vite preview' : 'development build'}. Real NativeChatMessageList, message projection, draft hook and editor; synthetic journal only. No Electron, transport, model, host session, or OS focus.`,
  reactProfilerAvailable: !production,
  phases: [],
  errors: [],
  browserClosed: false,
  serverClosed: false
}
let browser
let server
let closeServer
let cleaning
const cleanup = () =>
  (cleaning ??= (async () => {
    await browser?.close()
    result.browserClosed = true
    await closeServer?.()
    result.serverClosed = true
    writeFileSync(
      join(evidence, `${artifact}-ui-results.json`),
      `${JSON.stringify(result, null, 2)}\n`
    )
  })())
process.once('SIGTERM', () => {
  result.errors.push('60s process timeout')
  void cleanup().then(() => process.exit(1))
})

try {
  if (production) {
    server = await preview({
      configFile: join(root, 'config/vite.fixtures.config.ts'),
      mode: 'production',
      clearScreen: false,
      logLevel: 'warn',
      build: { outDir: join(root, '.cache/fixtures/native-chat-production') },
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
      clearScreen: false,
      logLevel: 'warn',
      server: { host: '127.0.0.1', port: 0, open: false, hmr: false }
    })
    closeServer = () => server.close()
    await server.listen()
  }
  const address = server.httpServer.address()
  const origin = `http://127.0.0.1:${address.port}`
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({
    viewport: result.viewport,
    locale: 'en-US',
    reducedMotion: 'reduce',
    serviceWorkers: 'block'
  })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (error) => result.errors.push(error.message))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  )
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  await page.goto(`${origin}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  const initialAt = performance.now()
  await page.evaluate(() =>
    window.__tavroComponentFixtureHost.render(
      'native-chat/NativeChatLongSession:longSession',
      'light'
    )
  )
  await page.waitForFunction(() =>
    ['ready', 'error'].includes(document.documentElement.dataset.fixtureState)
  )
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.fixtureError ?? null),
    null
  )
  const settle = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
  await settle()
  result.initialReadyMs = performance.now() - initialAt
  await page.evaluate(() => {
    window.__nativeChatPerf = { inputPaint: [], frames: [], longTasks: [] }
    let last = performance.now()
    const tick = (now) => {
      window.__nativeChatPerf.frames.push(now - last)
      last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    document.addEventListener('input', () => {
      const at = performance.now()
      requestAnimationFrame(() => window.__nativeChatPerf.inputPaint.push(performance.now() - at))
    })
    new PerformanceObserver((list) =>
      window.__nativeChatPerf.longTasks.push(...list.getEntries().map((entry) => entry.duration))
    ).observe({ type: 'longtask' })
  })
  const metrics = async () =>
    Object.fromEntries(
      (await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value])
    )
  const phase = async (name, action) => {
    await settle()
    await page.evaluate(() => {
      performance.clearMarks()
      performance.clearMeasures()
      window.__nativeChatPerf = { inputPaint: [], frames: [], longTasks: [] }
    })
    const before = await metrics()
    const start = performance.now()
    await action()
    await settle()
    const elapsedMs = performance.now() - start
    const after = await metrics()
    const ui = await page.evaluate(() => ({
      ...window.__nativeChatPerf,
      fixtureJournalMs: performance
        .getEntriesByName('native-chat-fixture:journal')
        .map((entry) => entry.duration),
      transcriptCommits: performance
        .getEntriesByName('native-chat-fixture:transcript')
        .map((entry) => entry.detail),
      composerCommits: performance
        .getEntriesByName('native-chat-fixture:composer')
        .map((entry) => entry.detail),
      mountedRows: document.querySelectorAll('[data-native-chat-window] [data-index]').length,
      elements: document.querySelectorAll('*').length,
      session: document.querySelector('[data-session]')?.dataset.session,
      revision: document.querySelector('[data-revision]')?.dataset.revision
    }))
    const summary = {
      name,
      elapsedMs,
      cdpStartSeconds: before.Timestamp,
      cdpEndSeconds: after.Timestamp,
      scriptMs: (after.ScriptDuration - before.ScriptDuration) * 1000,
      taskMs: (after.TaskDuration - before.TaskDuration) * 1000,
      heapUsed: after.JSHeapUsedSize,
      ...ui
    }
    assert.ok(ui.mountedRows > 0 && ui.mountedRows < 100, `virtual window: ${ui.mountedRows}`)
    result.phases.push(summary)
    return summary
  }
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.start')
  const text =
    'Long session draft input stays isolated while reviewing all 8192 synthetic messages.'
  await phase('typing', async () => {
    const editor = page.getByRole('textbox', { name: 'Synthetic draft' })
    await editor.pressSequentially(text)
    assert.equal(await editor.innerText(), text)
  })
  await phase('20 streamed replies', async () => {
    for (let index = 1; index <= 20; index++) {
      await page.getByRole('button', { name: 'Stream one revision' }).click()
      await page.waitForFunction(
        (revision) =>
          document.querySelector('[data-revision]').dataset.revision === String(revision),
        index
      )
    }
  })
  for (let cycle = 0; cycle < 4; cycle++) {
    await phase(`session switch ${cycle + 1}`, async () => {
      await page.getByRole('button', { name: 'Switch synthetic session' }).click()
      await page.waitForFunction(
        (session) => document.querySelector('[data-session]').dataset.session === session,
        cycle % 2 === 0 ? 'beta' : 'alpha'
      )
    })
    await cdp.send('HeapProfiler.collectGarbage')
    result.phases.at(-1).heapAfterGc = (await metrics()).JSHeapUsedSize
  }
  assert.equal(await page.getByRole('textbox', { name: 'Synthetic draft' }).innerText(), text)
  const profile = await cdp.send('Profiler.stop')
  writeFileSync(join(evidence, `${artifact}.cpuprofile`), JSON.stringify(profile.profile))
  await page.screenshot({ path: join(evidence, `${artifact}.png`), animations: 'disabled' })
  assert.deepEqual(result.errors, [])
  result.passed = true
} catch (error) {
  result.errors.push(error.stack ?? String(error))
  process.exitCode = 1
} finally {
  await cleanup()
}
console.log(
  JSON.stringify(
    {
      passed: result.passed,
      errors: result.errors,
      browserClosed: result.browserClosed,
      serverClosed: result.serverClosed,
      phases: result.phases.map(
        ({
          name,
          elapsedMs,
          scriptMs,
          mountedRows,
          transcriptCommits,
          heapAfterGc,
          longTasks
        }) => ({
          name,
          elapsedMs,
          scriptMs,
          mountedRows,
          transcriptCommits: transcriptCommits.length,
          heapAfterGc,
          longTasks
        })
      )
    },
    null,
    2
  )
)
