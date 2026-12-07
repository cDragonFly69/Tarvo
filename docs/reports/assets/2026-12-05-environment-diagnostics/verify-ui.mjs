import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'
import {
  ensureFixtureServer,
  stopFixtureServer
} from '../../../../config/scripts/component-fixtures/fixture-server-client.mjs'

const out = import.meta.dirname
const results = []
let server
let browser
try {
  server = await ensureFixtureServer()
  browser = await chromium.launch({ headless: true, channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 960, height: 760 } })
  page.setDefaultTimeout(15_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${server.url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  const render = async (name, theme = 'dark') => {
    await page.evaluate(
      ([id, selectedTheme]) => window.__tavroComponentFixtureHost.render(id, selectedTheme),
      [`agent-environment/AgentEnvironmentPanel:${name}`, theme]
    )
    await page.waitForFunction(() => document.documentElement.dataset.fixtureState === 'ready')
  }
  const configuration = page
    .locator('details')
    .filter({ has: page.locator('summary', { hasText: '系统配置与还原' }) })
  const manual = page
    .locator('details')
    .filter({ has: page.locator('summary', { hasText: '手动设置说明' }) })
  for (const theme of ['dark', 'light']) {
    await render('rateLimitedDialog', theme)
    const dialog = page.getByRole('dialog')
    assert.equal(await dialog.locator('[data-settings-row]').count(), 6)
    assert.match(await dialog.innerText(), /ipapi\.co.*HTTP 429/)
    await page.screenshot({ path: path.join(out, `rate-limit.${theme}.png`) })
    await configuration.locator('summary').click()
    assert.equal(await configuration.evaluate((element) => element.open), true)
    assert.match(await configuration.innerText(), /自动配置需要取得/)
    assert.match(await configuration.innerText(), /当前没有可还原的原始设置/)
    assert.equal(
      await dialog.getByRole('button', { name: '还原 Claude 系统设置', exact: true }).count(),
      0
    )
    assert.equal(await dialog.getByRole('button', { name: '应用以上变更', exact: true }).count(), 0)
    await manual.locator('summary').click()
    for (const [name, section] of [
      ['电脑定位服务', 'location'],
      ['打开日期与时间', 'timezone'],
      ['打开语言与地区', 'region']
    ]) {
      await manual.getByRole('button', { name, exact: true }).click()
      assert.equal(
        await page.locator('[data-fixture-settings]').getAttribute('data-fixture-settings'),
        section
      )
    }
    await page.screenshot({ path: path.join(out, `configuration.${theme}.png`) })
    await configuration.locator('summary').click()
    assert.equal(await configuration.evaluate((element) => element.open), false)
    await page.getByRole('button', { name: '重新检测', exact: true }).click()
    assert.equal(
      await page.locator('[data-fixture-checks]').getAttribute('data-fixture-checks'),
      '1'
    )
    results.push(
      `${theme}: 429 reason, nonempty configuration, no fabricated restore/apply, three settings callbacks, collapse and recheck`
    )
  }
  await render('rateLimitedRestoreDialog')
  assert.equal(await configuration.evaluate((element) => element.open), true)
  const restore = page.getByRole('button', { name: '还原 Claude 系统设置', exact: true })
  assert.equal(await restore.isEnabled(), true)
  await restore.click()
  assert.equal(
    await page.locator('[data-fixture-restores]').getAttribute('data-fixture-restores'),
    '1'
  )
  await page.screenshot({ path: path.join(out, 'restore-during-rate-limit.dark.png') })
  results.push('Existing saved settings remain restorable while IP lookup is rate-limited')
  await page.setViewportSize({ width: 360, height: 740 })
  await render('rateLimitedDialog')
  await configuration.locator('summary').click()
  await manual.locator('summary').click()
  const dialog = page.getByRole('dialog')
  const bounds = await dialog.boundingBox()
  assert(bounds.x >= 0 && bounds.x + bounds.width <= 360)
  assert(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth))
  await manual.getByRole('button', { name: '打开语言与地区', exact: true }).click()
  assert.equal(
    await page.locator('[data-fixture-settings]').getAttribute('data-fixture-settings'),
    'region'
  )
  await page.screenshot({ path: path.join(out, 'configuration.narrow.dark.png') })
  results.push(
    '360px viewport has no horizontal dialog overflow and manual settings remain clickable'
  )
  assert.deepEqual(errors, [])
  await writeFile(
    path.join(out, 'ui-verification.json'),
    `${JSON.stringify(
      {
        passed: true,
        viewports: [
          [960, 760],
          [360, 740]
        ],
        results,
        pageErrors: errors
      },
      null,
      2
    )}\n`
  )
  console.log(JSON.stringify({ passed: true, results }))
} finally {
  await browser?.close()
  if (server?.started) {
    await stopFixtureServer()
  }
}
