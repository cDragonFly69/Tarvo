import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import {
  ensureFixtureServer,
  callFixtureServer,
  stopFixtureServer
} from '../../../../config/scripts/component-fixtures/fixture-server-client.mjs'

const directory = import.meta.dirname
const resourceFailures = []
const pageErrors = []
const consoleErrors = []
let browser
try {
  const server = await ensureFixtureServer()
  browser = await chromium.launch({ headless: true, channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('response', (response) => {
    if (response.status() >= 400) {
      resourceFailures.push({ url: response.url(), status: response.status() })
    }
  })
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push({ message: message.text(), location: message.location() })
    }
  })
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.goto(`${server.url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  await page.evaluate(() =>
    window.__tavroComponentFixtureHost.render(
      'native-chat/usage/NativeChatUsageLimitRow:reserveAutomatic',
      'light'
    )
  )
  await page.waitForFunction(() => document.documentElement.dataset.fixtureState === 'ready')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle')
  await writeFile(
    `${directory}/fixture-resource-diagnostics.json`,
    `${JSON.stringify({ resourceFailures, pageErrors, consoleErrors }, null, 2)}\n`
  )
  const ids = [
    'reserveAutomatic',
    'reserveManual',
    'waitingForRecovery',
    'remoteManual',
    'automaticStopped',
    'savingChoice',
    'choseManual'
  ].map((id) => `native-chat/usage/NativeChatUsageLimitRow:${id}`)
  const result = await callFixtureServer(server.url, 'shot', {
    ids,
    theme: 'both',
    outDir: directory
  })
  await writeFile(`${directory}/quota-fixtures.json`, `${JSON.stringify(result, null, 2)}\n`)
  console.log(JSON.stringify({ resourceFailures, pageErrors, results: result.results }))
  if (
    resourceFailures.length ||
    consoleErrors.length ||
    pageErrors.length ||
    result.error ||
    result.results.some((item) => item.error || item.pageErrors.length)
  ) {
    process.exitCode = 1
  }
} finally {
  await browser?.close()
  const stopped = await stopFixtureServer()
  await writeFile(
    `${directory}/fixture-cleanup.json`,
    `${JSON.stringify({ browserClosed: browser?.isConnected() === false, serverStopped: stopped })}\n`
  )
}
