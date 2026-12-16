import { writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const { url } = await ensureFixtureServer()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const results = []
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(`${url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  for (const theme of ['light', 'dark']) {
    for (const surface of ['conversation', 'code', 'accounts', 'settings', 'updates', 'context']) {
      await page.evaluate(
        ([id, mode]) => window.__tavroComponentFixtureHost.render(id, mode),
        [`app-shell/chrome/UiPolish:${surface}`, theme]
      )
      await page.waitForFunction(
        () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState),
        undefined,
        { timeout: 60000 }
      )
      const result = await page.evaluate(() => {
        const frame = document.querySelector('#component-fixture-frame')
        const exists = (selector) => Boolean(document.querySelector(selector))
        return {
          error: document.documentElement.dataset.fixtureError,
          geometry: JSON.parse(frame.dataset.geometry || 'null'),
          accounts: exists('[data-sidebar-account-switch-view]'),
          settings: exists('[data-sidebar-settings-menu]'),
          updates: exists('[data-agent-cli-update-center]'),
          context: document
            .querySelector('[data-native-chat-context-usage]')
            ?.getAttribute('aria-expanded'),
          insideInput: exists('[data-composer-field] [data-native-chat-context-usage]')
        }
      })
      assert.equal(result.error, undefined)
      assert.equal(result.insideInput, false)
      assert.equal(result.accounts, surface === 'accounts')
      assert.equal(result.settings, surface === 'settings')
      assert.equal(result.updates, surface === 'updates')
      assert.equal(result.context, surface === 'context' ? 'true' : 'false')
      results.push({ theme, surface, ...result })
    }
    const [conversation, code] = results.filter((row) => row.theme === theme)
    assert.deepEqual(conversation.geometry, code.geometry)
  }
  await writeFile(
    'docs/reports/assets/2026-12-16-ui-polish-4-fixes/geometry-and-interactions.json',
    `${JSON.stringify({ viewport: { width: 1280, height: 900 }, modeDeltaPx: 0, results }, null, 2)}\n`
  )
  console.log('12 theme/surface checks passed; mode geometry delta: 0px')
} finally {
  await browser.close()
  await stopFixtureServer()
}
