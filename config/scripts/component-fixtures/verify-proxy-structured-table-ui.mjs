import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = 'docs/reports/assets/2026-12-17-proxy-structured-table-ui'
await mkdir(outDir, { recursive: true })

const fixture = 'settings/agents/network/AgentNetworkProxySection:structuredProxy'
const results = []
const { url } = await ensureFixtureServer()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })

function readMetrics() {
  const frame = document.getElementById('component-fixture-frame')
  const frameRect = frame?.getBoundingClientRect()
  const table = document.querySelector('[data-proxy-server-table]')
  const headerSpans = table
    ? [...table.querySelectorAll(':scope > div:first-child > span')].map((span) => ({
        text: span.textContent?.trim() ?? '',
        clipped: span.scrollWidth > span.clientWidth + 1
      }))
    : []
  const tableRect = table?.getBoundingClientRect()
  const inputs = [...document.querySelectorAll('[data-proxy-server-table] input')].map((input) => {
    const rect = input.getBoundingClientRect()
    return {
      field: input.getAttribute('data-proxy-host') ?? input.getAttribute('data-proxy-port') ?? '',
      left: Math.round(rect.left),
      right: Math.round(rect.right),
      clippedByTable: Boolean(tableRect && rect.right > tableRect.right + 1)
    }
  })
  return {
    tableExists: Boolean(table),
    headerSpans,
    tableOverflow: table ? table.scrollWidth - table.clientWidth : null,
    inputs,
    defaultProtocol:
      document.querySelector('[data-proxy-protocol="default"]')?.textContent?.trim() ?? '',
    defaultHost: document.querySelector('[data-proxy-host="default"]')?.value ?? null,
    defaultPort: document.querySelector('[data-proxy-port="default"]')?.value ?? null,
    authConfigured:
      document.querySelector('[data-proxy-auth-toggle]')?.getAttribute('data-auth-configured') ??
      null,
    advancedPanel: Boolean(document.querySelector('[data-proxy-advanced-panel]')),
    authPanel: Boolean(document.querySelector('[data-proxy-auth-panel]')),
    httpsHost: document.querySelector('[data-proxy-host="https"]')?.value ?? null,
    httpsPort: document.querySelector('[data-proxy-port="https"]')?.value ?? null,
    remoteDns:
      document.querySelector('[data-proxy-remote-dns]')?.getAttribute('data-state') ?? null,
    bypassValue: document.querySelector('[data-proxy-bypass-list]')?.value ?? null,
    passwordType: document.querySelector('[data-proxy-auth-password]')?.type ?? null,
    hasCliInstall: Boolean(document.querySelector('[data-proxy-cli-install-section]')),
    bodyText: document.body.textContent ?? '',
    frame: frameRect
      ? {
          x: Math.max(0, frameRect.left - 8),
          y: Math.max(0, frameRect.top - 8),
          width: frameRect.width + 16,
          height: frameRect.height + 16
        }
      : null
  }
}

try {
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1400 } })
    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') {
        pageErrors.push(message.text())
      }
    })
    await page.goto(`${url}/fixtures.html?worker=1`)
    await page.waitForFunction(() => Boolean(window.__tavroComponentFixtureHost), undefined, {
      timeout: 60000
    })
    await page.evaluate(
      ([id, mode]) => window.__tavroComponentFixtureHost.render(id, mode),
      [fixture, theme]
    )
    await page.waitForFunction(
      () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState),
      undefined,
      { timeout: 60000 }
    )
    const renderError = await page.evaluate(
      () => document.documentElement.dataset.fixtureError ?? null
    )
    assert.equal(renderError, null, `${theme}: ${renderError}`)
    assert.deepEqual(pageErrors, [], `${theme} page errors`)

    await page.waitForSelector('[data-proxy-server-table]')
    const initial = await page.evaluate(readMetrics)
    assert.equal(initial.tableExists, true, `${theme}: table missing`)
    const headerTexts = initial.headerSpans.map((span) => span.text)
    const expectedHeaders = [
      ['URL protocol', 'Proxy protocol', 'Proxy server', 'Proxy port', 'Authentication'],
      ['网址协议', '代理协议', '代理服务器', '代理端口', '认证']
    ]
    assert.ok(
      expectedHeaders.some((expected) => JSON.stringify(expected) === JSON.stringify(headerTexts)),
      `${theme}: unexpected headers ${JSON.stringify(headerTexts)}`
    )
    assert.equal(
      initial.headerSpans.some((span) => span.clipped),
      false,
      `${theme}: clipped header`
    )
    assert.ok((initial.tableOverflow ?? 0) <= 1, `${theme}: table horizontal overflow`)
    assert.equal(initial.defaultProtocol, 'HTTP')
    assert.equal(initial.defaultHost, '127.0.0.1')
    assert.equal(initial.defaultPort, '7897')
    assert.equal(initial.authConfigured, 'true')
    assert.equal(initial.advancedPanel, false)
    assert.equal(initial.authPanel, false)
    assert.equal(initial.bypassValue, '127.0.0.1\n::1\nlocalhost')
    assert.equal(initial.hasCliInstall, true)
    assert.ok(!initial.bodyText.includes('fixture-secret'), `${theme}: secret leaked in text`)
    assert.ok(initial.frame, `${theme}: missing fixture frame`)

    const baseName = 'structured'
    await page.screenshot({
      path: `${outDir}/${baseName}-default.${theme}.png`,
      clip: initial.frame,
      animations: 'disabled'
    })
    results.push({
      theme,
      state: 'default',
      path: `${outDir}/${baseName}-default.${theme}.png`,
      metrics: { ...initial, bodyText: undefined, frame: undefined }
    })

    await page.locator('[data-proxy-advanced-toggle]').click()
    await page.waitForSelector('[data-proxy-advanced-panel]')
    const advanced = await page.evaluate(readMetrics)
    assert.equal(advanced.advancedPanel, true)
    assert.equal(advanced.httpsHost, '127.0.0.1')
    assert.equal(advanced.httpsPort, '1080')
    assert.equal(advanced.remoteDns, 'checked')
    await page.screenshot({
      path: `${outDir}/${baseName}-advanced.${theme}.png`,
      clip: advanced.frame,
      animations: 'disabled'
    })
    results.push({
      theme,
      state: 'advanced',
      path: `${outDir}/${baseName}-advanced.${theme}.png`,
      metrics: { ...advanced, bodyText: undefined, frame: undefined }
    })

    await page.locator('[data-proxy-advanced-toggle]').click()
    await page.waitForSelector('[data-proxy-advanced-panel]', { state: 'detached' })
    await page.locator('[data-proxy-auth-toggle]').click()
    await page.waitForSelector('[data-proxy-auth-panel]')
    const auth = await page.evaluate(readMetrics)
    assert.equal(auth.authPanel, true)
    assert.equal(auth.passwordType, 'password')
    assert.ok(!auth.bodyText.includes('fixture-secret'), `${theme}: secret leaked after auth open`)
    await page.screenshot({
      path: `${outDir}/${baseName}-auth.${theme}.png`,
      clip: auth.frame,
      animations: 'disabled'
    })
    results.push({
      theme,
      state: 'auth',
      path: `${outDir}/${baseName}-auth.${theme}.png`,
      metrics: { ...auth, bodyText: undefined, frame: undefined }
    })
    assert.deepEqual(pageErrors, [], `${theme} page errors after interaction`)
    await page.close()
  }
} finally {
  await browser.close()
  await stopFixtureServer()
}

await writeFile(
  `${outDir}/verification.json`,
  `${JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2)}\n`
)
console.log(
  JSON.stringify(
    {
      screenshots: results.map((result) => ({
        path: result.path,
        theme: result.theme,
        state: result.state,
        clippedHeaders: result.metrics.headerSpans.filter((span) => span.clipped).length,
        tableOverflow: result.metrics.tableOverflow
      }))
    },
    null,
    2
  )
)
