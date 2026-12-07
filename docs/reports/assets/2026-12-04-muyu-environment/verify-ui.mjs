import { chromium } from 'playwright-core'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

const root = process.cwd()
const out = import.meta.dirname
const server = JSON.parse(await readFile(path.join(root, '.cache/fixtures/server.json'), 'utf8'))
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
const results = []
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 760 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`${server.url}/fixtures.html?worker=1`)
  await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
  const render = async (id, theme = 'dark') => {
    await page.evaluate(
      ([fixtureId, fixtureTheme]) =>
        window.__tavroComponentFixtureHost.render(fixtureId, fixtureTheme),
      [id, theme]
    )
    await page.waitForFunction(() => document.documentElement.dataset.fixtureState === 'ready')
  }
  await render('agent-environment/AgentEnvironmentPanel:dialog')
  const dialog = page.getByRole('dialog')
  assert.equal(await dialog.locator('[data-settings-row]').count(), 6)
  const bounds = await dialog.boundingBox()
  assert.equal(Math.round(bounds.width), 576)
  await page.getByRole('checkbox').check()
  assert.equal(await page.getByRole('checkbox').getAttribute('data-state'), 'checked')
  await page.getByRole('button', { name: '重新检测', exact: true }).click()
  assert.equal(await page.locator('[data-fixture-checks]').getAttribute('data-fixture-checks'), '1')
  await page.getByRole('button', { name: '打开网络设置', exact: true }).click()
  assert.equal(
    await page.locator('[data-fixture-settings]').getAttribute('data-fixture-settings'),
    'network'
  )
  const scroll = dialog.locator('.scrollbar-sleek')
  assert(await scroll.evaluate((element) => element.scrollHeight > element.clientHeight))
  await scroll.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await page.screenshot({ path: path.join(out, 'dialog-scrolled.dark.png') })
  await page.getByRole('button', { name: '关闭', exact: true }).first().click()
  assert.equal(await page.getByRole('dialog').count(), 0)
  results.push(
    'Six rows, 576px dialog, checkbox callback, recheck, settings callback, scroll, close'
  )
  await page.setViewportSize({ width: 360, height: 740 })
  await render('agent-environment/AgentEnvironmentPanel:narrowDialog')
  const narrowBounds = await page.getByRole('dialog').boundingBox()
  assert(narrowBounds.x >= 0 && narrowBounds.x + narrowBounds.width <= 360)
  assert(
    await page.getByRole('dialog').evaluate((element) => element.scrollWidth <= element.clientWidth)
  )
  await page.screenshot({ path: path.join(out, 'dialog-mobile.dark.png') })
  results.push('360px viewport has no horizontal dialog overflow')
  await page.setViewportSize({ width: 960, height: 760 })
  await render('app-rail/AppRailAccountMenu:environmentMenu')
  assert.equal(await page.getByRole('dialog').count(), 1)
  assert.equal(await page.getByRole('combobox').count(), 1)
  results.push('Real account menu entry opens local environment dialog and visible agent selector')
  await render('agent-environment/AgentEnvironmentPanel:startupDisabled')
  assert.equal(await page.getByRole('dialog').count(), 0)
  results.push('Disabled startup preference does not open a diagnostic dialog')
  assert.deepEqual(errors, [])
  await writeFile(
    path.join(out, 'ui-verification.json'),
    `${JSON.stringify({ passed: true, viewport: [960, 760], results }, null, 2)}\n`
  )
  console.log(JSON.stringify({ passed: true, results }))
} finally {
  await browser.close()
}
