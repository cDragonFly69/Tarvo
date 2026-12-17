import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { ensureFixtureServer, stopFixtureServer } from './fixture-server-client.mjs'

const outDir = 'docs/reports/assets/2026-12-17-proxy-in-app-cli-download'
await mkdir(outDir, { recursive: true })

const cases = [
  {
    fixture: 'settings/agents/network/AgentNetworkProxySection:cliInstallProgress',
    name: 'cli-install-progress',
    expect: {
      proxy: 'configured',
      statuses: { claude: 'active', codex: 'installed', antigravity: 'failed', opencode: 'idle' },
      hasProgress: true,
      text: ['42.6 MB', '98.0 MB', '0.130.0', 'http://proxy.corp.local:8080']
    }
  },
  {
    fixture: 'settings/agents/network/AgentNetworkProxySection:cliInstallDirect',
    name: 'cli-install-direct',
    expect: {
      proxy: 'direct',
      statuses: { claude: 'idle', codex: 'installed', antigravity: 'idle', opencode: 'idle' },
      hasProgress: false,
      text: ['0.130.0']
    }
  }
]

const results = []
const { url } = await ensureFixtureServer()
const browser = await chromium.launch({ headless: true, channel: 'chrome' })
try {
  for (const entry of cases) {
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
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
        [entry.fixture, theme]
      )
      await page.waitForFunction(
        () => ['ready', 'error'].includes(document.documentElement.dataset.fixtureState),
        undefined,
        { timeout: 60000 }
      )
      const renderError = await page.evaluate(
        () => document.documentElement.dataset.fixtureError ?? null
      )
      assert.equal(renderError, null, `${entry.name}/${theme}: ${renderError}`)
      assert.deepEqual(pageErrors, [], `${entry.name}/${theme} page errors`)

      const metrics = await page.evaluate(() => {
        const section = document.querySelector('[data-proxy-cli-install-section]')
        const proxy = document.querySelector('[data-proxy-cli-install-proxy]')
        const statuses = {}
        for (const row of document.querySelectorAll('[data-proxy-cli-install-agent]')) {
          statuses[row.getAttribute('data-proxy-cli-install-agent')] = row.getAttribute(
            'data-proxy-cli-install-status'
          )
        }
        const frame = document.getElementById('component-fixture-frame')
        const rect = frame?.getBoundingClientRect()
        return {
          hasSection: Boolean(section),
          proxy: proxy?.getAttribute('data-proxy-cli-install-proxy') ?? null,
          proxyText: proxy?.textContent ?? '',
          statuses,
          hasProgress: Boolean(section?.querySelector('[role="progressbar"]')),
          text: section?.textContent ?? '',
          bodyText: document.body.textContent ?? '',
          frame: rect
            ? {
                x: Math.max(0, rect.left - 8),
                y: Math.max(0, rect.top - 8),
                width: rect.width + 16,
                height: rect.height + 16
              }
            : null
        }
      })
      assert.equal(metrics.hasSection, true, `${entry.name}/${theme}: section missing`)
      assert.equal(metrics.proxy, entry.expect.proxy, `${entry.name}/${theme}: proxy hint`)
      assert.deepEqual(metrics.statuses, entry.expect.statuses, `${entry.name}/${theme}: statuses`)
      assert.equal(
        metrics.hasProgress,
        entry.expect.hasProgress,
        `${entry.name}/${theme}: progress`
      )
      for (const needle of entry.expect.text) {
        assert.ok(metrics.text.includes(needle), `${entry.name}/${theme}: missing ${needle}`)
      }
      assert.ok(!metrics.bodyText.includes('secret'), `${entry.name}/${theme}: leaked credential`)
      const path = `${outDir}/${entry.name}.${theme}.png`
      await page.screenshot({ path, clip: metrics.frame, animations: 'disabled' })
      results.push({
        fixture: entry.fixture,
        theme,
        path,
        proxy: metrics.proxy,
        proxyText: metrics.proxyText,
        statuses: metrics.statuses,
        hasProgress: metrics.hasProgress,
        screenshotBytes: metrics.frame
          ? `${Math.round(metrics.frame.width)}x${Math.round(metrics.frame.height)}`
          : null,
        pageErrors
      })
      await page.close()
    }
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
    { results: results.map((result) => ({ path: result.path, statuses: result.statuses })) },
    null,
    2
  )
)
