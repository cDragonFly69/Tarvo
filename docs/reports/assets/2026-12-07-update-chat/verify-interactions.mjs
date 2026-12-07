import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const evidence = import.meta.dirname
const root = resolve(evidence, '../../../..')
const result = {
  environment:
    'Real renderer components; synthetic conversation and updater host responses. No live account, installer or model calls.',
  viewport: { width: 1100, height: 820 },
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
  const page = await browser.newPage({
    viewport: result.viewport,
    locale: 'zh-CN',
    serviceWorkers: 'block'
  })
  page.setDefaultTimeout(10000)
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
  const screenshot = async (name) => {
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
          .map((animation) => animation.finished.catch(() => {}))
      )
    )
    await page.screenshot({ path: join(evidence, `${name}.png`) })
  }
  for (const theme of ['light', 'dark']) {
    await render('app-rail/AppRailUpdateButton:available', theme)
    const update = page.locator('[data-app-update-state]')
    assert.equal(await update.count(), 1)
    await update.click()
    await page.waitForFunction(() =>
      document.querySelector('[data-app-update-state="downloading"]')
    )
    assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'), '42')
    assert.equal(await update.getAttribute('aria-disabled'), 'true')
    assert.deepEqual(
      await page.evaluate(() => JSON.parse(document.documentElement.dataset.updateDownloadRequest)),
      { installAfterDownload: true }
    )
    await screenshot(`download-progress-${theme}`)
    result.checks.push({ theme, downloadRequestsAutomaticInstall: true, progress: 42 })

    await render('app-rail/AppRailUpdateButton:idle', theme)
    assert.equal(await page.locator('[data-app-update-state]').count(), 0)
    await page.locator('button[aria-haspopup="menu"]').click()
    const check = page.getByRole('menuitem', { name: '检查更新', exact: true })
    assert.equal(await check.count(), 1)
    assert.equal((await check.innerText()).includes('1.4.'), false)
    await screenshot(`check-update-menu-${theme}`)
    await check.click()
    await page.waitForFunction(() => document.querySelector('[data-app-update-state="available"]'))
    result.checks.push({ theme, shortMenuLabel: true, checkShowsDownload: true })

    await render('native-chat/NativeChatTurnSummary:running', theme)
    const summary = page.locator('[data-native-chat-turn-summary]').first()
    const plan = summary.locator('[data-turn-task-summary] > button')
    const diff = summary.locator('[data-turn-diff-rollup] > div > button').first()
    assert.equal(await plan.getAttribute('aria-expanded'), 'true')
    assert.equal(await diff.getAttribute('aria-expanded'), 'false')
    assert.equal(await summary.getByRole('list', { name: '任务' }).isVisible(), true)
    const run = page.locator('[data-native-chat-tool-run-state]').first()
    assert.equal(await run.getAttribute('aria-expanded'), 'true')
    assert.equal(await page.locator('[data-turn-task-summary]').count(), 1)
    assert.equal(await page.getByRole('list', { name: '任务', exact: true }).count(), 1)
    await screenshot(`chat-running-${theme}`)
    await page.getByRole('button', { name: '完成执行', exact: true }).click()
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-turn-task-summary] > button')
          ?.getAttribute('aria-expanded') === 'false'
    )
    assert.equal(await diff.getAttribute('aria-expanded'), 'false')
    await summary.getByRole('list', { name: '任务' }).waitFor({ state: 'hidden' })
    const answer = page.getByText('已完成更新入口和聊天展示调整。', { exact: true })
    const summaryBounds = await summary.boundingBox()
    const answerBounds = await answer.boundingBox()
    assert.ok(summaryBounds.y + summaryBounds.height <= answerBounds.y)
    await screenshot(`chat-completed-${theme}`)
    await plan.click()
    await diff.click()
    const file = summary.getByRole('button', { name: 'src/update-menu.tsx +1 -1', exact: true })
    await file.click()
    assert.equal(await file.getAttribute('aria-expanded'), 'true')
    assert.equal(await summary.getByRole('list', { name: '任务' }).isVisible(), true)
    await summary
      .getByText('Check for updates', { exact: false })
      .first()
      .waitFor({ state: 'visible' })
    await screenshot(`chat-expanded-${theme}`)
    result.checks.push({
      theme,
      runningPlanOpen: true,
      finishedPlanCollapsed: true,
      summariesBeforeAnswer: true,
      expandsRealFilePatch: true,
      oneTaskListOnly: true
    })
  }
  await render('app-rail/AppRailUpdateButton:failed', 'light')
  await page.getByRole('button', { name: '重试下载', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('[data-app-update-state="downloading"]'))
  result.checks.push({ downloadRetry: true })
  await render('native-chat/NativeChatTurnSummary:claudeCompleted', 'light')
  assert.equal(
    await page.locator('[data-turn-task-summary] > button').first().getAttribute('aria-expanded'),
    'false'
  )
  assert.equal(
    await page
      .locator('[data-turn-diff-rollup] > div > button')
      .first()
      .getAttribute('aria-expanded'),
    'false'
  )
  await screenshot('claude-completed-narrow')
  result.checks.push({ claudeNarrow: true })
  await render('native-chat/NativeChatTurnSummary:providerOpened', 'dark')
  const providerSummary = page.locator('[data-native-chat-turn-summary]').first()
  assert.equal(await providerSummary.locator('[data-turn-diff-rollup]').count(), 1)
  assert.equal(await providerSummary.locator('[data-turn-task-summary]').count(), 1)
  const providerSummaryBounds = await providerSummary.boundingBox()
  const providerAnswerBounds = await page
    .getByText('已完成更新入口和聊天展示调整。', { exact: true })
    .boundingBox()
  assert.ok(providerSummaryBounds.y + providerSummaryBounds.height <= providerAnswerBounds.y)
  await screenshot('provider-opened-summary')
  result.checks.push({ providerOpenedTurnSummaryRetained: true })
  await render('native-chat/tools/tasks/NativeChatStructuredSessionStatus:lifecycle', 'light')
  await page.locator('[data-worker-dock-card]').waitFor({ state: 'visible' })
  await screenshot('nodes-running')
  await page.getByRole('button', { name: '完成节点', exact: true }).click()
  await page.locator('[data-worker-dock-card]').waitFor({ state: 'hidden' })
  await screenshot('nodes-completed')
  await page.getByRole('button', { name: '重新执行节点', exact: true }).click()
  await page.locator('[data-worker-dock-card]').waitFor({ state: 'visible' })
  result.checks.push({ nodeCardActiveOnly: true, newRunReopens: true })
  assert.deepEqual(result.errors, [])
  result.passed = true
} catch (error) {
  result.errors.push(error.stack ?? String(error))
  process.exitCode = 1
} finally {
  await cleanup()
}
console.log(JSON.stringify(result, null, 2))
