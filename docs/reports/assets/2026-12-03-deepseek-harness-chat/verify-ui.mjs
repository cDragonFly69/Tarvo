import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import {
  ensureFixtureServer,
  stopFixtureServer
} from '../../../../config/scripts/component-fixtures/fixture-server-client.mjs'

const server = await ensureFixtureServer()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const result = {
  passed: false,
  viewport: { width: 1280, height: 900 },
  checks: [],
  errors: [],
  missing: []
}
try {
  const page = await browser.newPage({ viewport: result.viewport, locale: 'zh-CN' })
  page.on('pageerror', (error) => result.errors.push(error.message))
  page.on('response', (response) => {
    if (response.status() === 404) {
      result.missing.push(new URL(response.url()).pathname)
    }
  })
  await page.goto(`${server.url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  for (const theme of ['light', 'dark']) {
    for (const id of [
      'agent/AgentLaunchPicker:dropdownDeepSeekHarness',
      'worktree-creation/DraftAgentLaunchBar:deepSeekHarness'
    ]) {
      await page.evaluate(
        ([id, theme]) => window.__tavroComponentFixtureHost.render(id, theme),
        [id, theme]
      )
      await page.waitForFunction(() =>
        ['ready', 'error'].includes(document.documentElement.dataset.fixtureState)
      )
      assert.equal(
        await page.evaluate(() => document.documentElement.dataset.fixtureState),
        'ready'
      )
      const text = await page.locator('body').innerText()
      if (id.startsWith('agent/')) {
        assert.ok(text.includes('DeepSeek-V4.1-Flash'))
        assert.ok(text.includes('DeepSeek-V4-Pro'))
        assert.equal(
          await page.getByRole('tab', { name: 'DeepSeek Harness' }).getAttribute('aria-selected'),
          'true'
        )
      } else {
        assert.ok(text.includes('DeepSeek Harness'))
      }
      const clip = await page.evaluate(() =>
        JSON.parse(document.documentElement.dataset.fixtureClip ?? 'null')
      )
      const filename = `${id.replaceAll('/', '__').replaceAll(':', '--')}.${theme}.png`
      await page.screenshot({
        path: join(import.meta.dirname, filename),
        ...(clip ? { clip } : {})
      })
      result.checks.push(`${id} (${theme})`)
    }
  }
  assert.deepEqual(result.errors, [])
  assert.deepEqual(
    result.missing.filter((path) => path !== '/favicon.ico'),
    []
  )
  result.passed = true
} finally {
  await browser.close()
  if (server.started) {
    await stopFixtureServer()
  }
  await writeFile(
    join(import.meta.dirname, 'ui-verification.json'),
    `${JSON.stringify(result, null, 2)}\n`
  )
}
console.log(JSON.stringify(result))
