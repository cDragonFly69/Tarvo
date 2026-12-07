import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import {
  ensureFixtureServer,
  stopFixtureServer
} from '../../../../config/scripts/component-fixtures/fixture-server-client.mjs'

const evidence = import.meta.dirname
const server = await ensureFixtureServer()
const record = { passed: false, shots: [], checks: [], errors: [], browserClosed: false }
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (error) => record.errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') {
      record.errors.push(message.text())
    }
  })
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === server.url ? route.continue() : route.abort()
  )
  async function render(name, theme = 'light', web = false) {
    await page.goto(`${server.url}/fixtures.html?worker=1`)
    await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost))
    await page.evaluate(
      async ({ name, theme, web }) => {
        window.__TAVRO_WEB_CLIENT__ = web
        await window.__tavroComponentFixtureHost.render(`settings/mcp-servers/${name}`, theme)
      },
      { name, theme, web }
    )
    await page.waitForFunction(() =>
      ['ready', 'error'].includes(document.documentElement.dataset.fixtureState)
    )
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.fixtureError ?? null),
      null
    )
  }
  async function capture(name) {
    const dialog = page.getByRole('dialog')
    const metrics = await dialog.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      return {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        contentWidth: element.scrollWidth,
        visibleWidth: element.clientWidth
      }
    })
    const viewport = page.viewportSize()
    await page.screenshot({ path: join(evidence, name), animations: 'disabled' })
    record.shots.push({ name, viewport, metrics })
    assert.ok(metrics.x >= 0 && metrics.y >= 0)
    assert.ok(metrics.x + metrics.width <= viewport.width + 1)
    assert.ok(metrics.y + metrics.height <= viewport.height + 1)
    assert.ok(metrics.contentWidth <= metrics.visibleWidth)
  }
  for (const theme of ['dark', 'light']) {
    for (const name of ['local', 'narrow', 'remote', 'settingsError']) {
      await page.setViewportSize(
        name === 'narrow' ? { width: 360, height: 640 } : { width: 1280, height: 900 }
      )
      await render(`CuaDriverPermissionSetup:${name}`, theme)
      const openButtons = page.getByRole('button', { name: /打开.*设置/ })
      assert.equal(await openButtons.count(), name === 'remote' ? 0 : 2)
      if (name === 'settingsError') {
        assert.match(await page.getByRole('alert').innerText(), /无法打开系统设置/)
      }
      await capture(`settings__mcp-servers__CuaDriverPermissionSetup--${name}.${theme}.png`)
    }
  }
  await render('CuaDriverPermissionSetup:local')
  await page.evaluate(() => {
    window.__cuaPermissionCalls = []
    window.api.developerPermissions.openSettings = ({ id }) => {
      window.__cuaPermissionCalls.push(id)
      return new Promise((resolve) => {
        window.__releaseCuaSettings = resolve
      })
    }
  })
  const accessibility = page.getByRole('button', { name: '打开辅助功能设置', exact: true })
  const screen = page.getByRole('button', { name: '打开屏幕录制设置', exact: true })
  for (const button of [accessibility, screen]) {
    await button.click()
    assert.equal(await accessibility.isDisabled(), true)
    assert.equal(await screen.isDisabled(), true)
    await page.evaluate(() => window.__releaseCuaSettings())
    await page.waitForFunction(() => !document.querySelector('[role="dialog"] button').disabled)
  }
  assert.deepEqual(await page.evaluate(() => window.__cuaPermissionCalls), [
    'accessibility',
    'screen'
  ])
  record.checks.push(
    'Local buttons use the existing Accessibility/Screen Recording API; pending actions disable both buttons. OS settings calls are intercepted.'
  )

  await render('CuaDriverPermissionSetup:local', 'light', true)
  assert.equal(await page.getByRole('button', { name: /打开.*设置/ }).count(), 0)
  assert.match(await page.getByRole('dialog').innerText(), /当前客户端无法/)
  record.checks.push(
    'Web client shows execution-host instructions and has no local settings action.'
  )

  await render('CuaDriverPermissionSetup:existing')
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: '设置系统权限', exact: true }).click()
    await page.getByRole('dialog').waitFor()
    await page.getByRole('button', { name: '关闭', exact: true }).click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
  }
  record.checks.push('The saved-server setup entry opens, closes, and reopens the guide.')

  await render('McpServersCatalog:cuaCommand')
  await page.evaluate(() => {
    window.api.runtime.call = async ({ method, params }) => {
      if (method === 'mcpServers.add') {
        return {
          ok: true,
          result: {
            server: {
              id: 'fixture-cua',
              name: params.config.name,
              detail: 'cua-driver mcp',
              transport: 'command',
              remote: false,
              agentsOff: [],
              workspaces: { later: true, on: [], off: [] },
              sharedProcess: false
            }
          }
        }
      }
      if (method === 'mcpServers.sessions.stale') {
        return { ok: true, result: { count: 0, restartable: 0 } }
      }
      throw new Error(`Unexpected fixture RPC: ${method}`)
    }
  })
  await page.getByRole('button', { name: '添加', exact: true }).click()
  await page.getByRole('heading', { name: 'Cua Driver 系统权限', exact: true }).waitFor()
  await capture('after-add.light.png')
  await page.setViewportSize({ width: 360, height: 320 })
  await page.waitForFunction(() => {
    const rect = document.querySelector('[role="dialog"]').getBoundingClientRect()
    return rect.x >= 16 && rect.width <= 328 && rect.y >= 0 && rect.bottom <= 320
  })
  await page.getByRole('button', { name: '关闭', exact: true }).scrollIntoViewIfNeeded()
  const closeBox = await page.getByRole('button', { name: '关闭', exact: true }).boundingBox()
  record.shortViewport = {
    closeBox,
    dialog: await page.getByRole('dialog').evaluate((el) => ({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      overflowY: getComputedStyle(el).overflowY,
      className: el.className
    }))
  }
  await capture('after-add-short.light.png')
  assert.ok(closeBox && closeBox.y >= 0 && closeBox.y + closeBox.height <= 320)
  record.checks.push(
    'Successful add enters the guide; a 360×320 viewport scrolls to the Close button. The add RPC is a fixture response, with no MCP configuration write.'
  )
  assert.deepEqual(record.errors, [])
  record.passed = true
} finally {
  await browser?.close()
  record.browserClosed = true
  record.fixtureServerStopped = await stopFixtureServer()
  writeFileSync(join(evidence, 'ui-results.json'), `${JSON.stringify(record, null, 2)}\n`)
}
console.log(JSON.stringify(record))
