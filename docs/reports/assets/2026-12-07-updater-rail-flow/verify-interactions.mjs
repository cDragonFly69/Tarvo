import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'
import {
  ensureFixtureServer,
  stopFixtureServer
} from '../../../../config/scripts/component-fixtures/fixture-server-client.mjs'

const outDir = path.resolve(import.meta.dirname)
await mkdir(outDir, { recursive: true })

const server = await ensureFixtureServer()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
page.on('console', (msg) => {
  if (msg.type() === 'error') {
    errors.push(msg.text())
  }
})

try {
  await page.goto(`${server.url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  await page.evaluate(() =>
    window.__tavroComponentFixtureHost.render('app-rail/AppRailUpdateButton:idle', 'light')
  )
  await page.waitForFunction(() => document.documentElement.dataset.fixtureState === 'ready')

  await page.evaluate(() => {
    window.__checkCalls = 0
    window.__downloadCalls = []
    let releaseCheck = null
    window.__releasePendingCheck = () => releaseCheck?.()
    const origCheck = window.api.updater.check
    window.api.updater.check = () => {
      window.__checkCalls += 1
      return new Promise((resolve) => {
        releaseCheck = async () => {
          await origCheck()
          resolve()
        }
      })
    }
    window.api.updater.download = async (options) => {
      window.__downloadCalls.push(options)
    }
  })

  // 1. Open account menu and click 检查更新
  await page.locator('[data-app-rail-item="account"]').click()
  const checkItem = page.getByRole('menuitem', { name: /检查更新|Check for updates/i })
  await checkItem.waitFor({ state: 'visible' })
  await checkItem.click()

  // Menu stays open while checking and check-update icon spins.
  const spinningItem = page.getByRole('menuitem', { name: /正在检查更新|Checking for updates/i })
  await spinningItem.waitFor({ state: 'visible' })
  const hasSpinClass = await spinningItem.locator('svg.animate-spin').count()
  assert.equal(hasSpinClass, 1, 'Expected check-update icon to spin while checking')
  await page.screenshot({ path: path.join(outDir, 'interactive-checking-spin.png') })

  // 2. Finish check -> update becomes available, menu auto-closes, download button appears above quota/account rail.
  await page.evaluate(() => window.__releasePendingCheck())
  await page.locator('[data-app-update-state="available"]').waitFor({ state: 'visible' })
  await page.getByRole('menu').waitFor({ state: 'hidden' })

  const updateBox = await page.locator('[data-app-update-state="available"]').boundingBox()
  const accountBox = await page.locator('[data-app-rail-item="account"]').boundingBox()
  assert.ok(
    updateBox && accountBox && updateBox.y < accountBox.y,
    'Update button should sit above account rail'
  )
  await page.screenshot({ path: path.join(outDir, 'interactive-available-button.png') })

  // 3. Click download button -> triggers download with installAfterDownload: true
  await page.locator('[data-app-update-state="available"]').click()
  await page.waitForFunction(() => window.__downloadCalls.length === 1)
  const downloadCalls = await page.evaluate(() => window.__downloadCalls)
  assert.deepEqual(downloadCalls, [{ installAfterDownload: true }])

  assert.deepEqual(errors, [])
  console.log(
    JSON.stringify({
      passed: true,
      spinnerActiveWhileChecking: hasSpinClass === 1,
      menuAutoClosedOnSettle: true,
      downloadCalls
    })
  )
} finally {
  await browser.close()
  await stopFixtureServer()
}
