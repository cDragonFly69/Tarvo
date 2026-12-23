// Drives the built Tavro Electron app and screenshots the network agent list.
import { _electron as electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = process.env.TAVRO_HARNESS_ROOT || process.cwd()
const outDir = path.join(root, 'docs', 'reports', 'assets', 'network-hide-idle-agents')
mkdirSync(outDir, { recursive: true })

const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-nethide-'))
const isolatedHome = path.join(userDataDir, 'home')
mkdirSync(isolatedHome, { recursive: true, mode: 0o700 })
writeFileSync(
  path.join(userDataDir, 'orca-data.json'),
  `${JSON.stringify({ settings: { uiLanguage: 'zh' } })}\n`
)

const idle = (agent) => ({
  agent,
  bytesTotal: 0,
  blockedCount: 0,
  directCount: 0,
  healthSegments: 0
})

const base = {
  proxyClientName: 'FlClash',
  egress: {
    ip: '91.245.92.38',
    countryName: '美国',
    countryCode: 'US',
    ipTypeLabel: '未知类型',
    grade: 'B'
  },
  totals: { blocked: 0, direct: 0 },
  recentConnections: [],
  updatedAt: 1
}

const idleSnapshot = {
  ...base,
  proxyClientName: '系统直连',
  egress: null,
  agents: ['claude', 'codex', 'antigravity', 'grok', 'cursor', 'deepseek', 'other'].map(idle)
}

const activeSnapshot = {
  ...base,
  totals: { blocked: 1, direct: 2 },
  updatedAt: 2,
  agents: [
    { ...idle('claude'), bytesTotal: 34.5 * 1024 * 1024, healthSegments: 9 },
    { ...idle('codex'), blockedCount: 1, directCount: 2 },
    idle('antigravity'),
    idle('grok'),
    idle('cursor'),
    idle('deepseek'),
    idle('other')
  ]
}

const report = {
  scope: 'Built Electron app · network panel hides agents that have not used the network',
  assertions: {},
  consoleErrors: [],
  pageErrors: []
}

const { ELECTRON_RUN_AS_NODE: _unused, ...cleanEnv } = process.env
void _unused
const env = Object.fromEntries(
  Object.entries({
    ...cleanEnv,
    HOME: isolatedHome,
    USERPROFILE: isolatedHome,
    TAVRO_E2E_USER_DATA_DIR: userDataDir,
    TAVRO_E2E_HOME_DIR: isolatedHome,
    TAVRO_BACKGROUND_LAUNCH: '1',
    TAVRO_E2E_HEADLESS: '1',
    TAVRO_DISABLE_MACOS_LOGIN_SHELL: '1',
    NODE_ENV: 'development'
  }).filter((entry) => typeof entry[1] === 'string')
)

async function pushSnapshot(app, snapshot) {
  await app.evaluate(({ BrowserWindow }, payload) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('networkMonitor:update', payload)
      }
    }
  }, snapshot)
}

let app
try {
  app = await electron.launch({
    args: [
      '--password-store=basic',
      '--use-mock-keychain',
      root,
      '-ApplePersistenceIgnoreState',
      'YES'
    ],
    env,
    timeout: 120000
  })
  const page = await app.firstWindow({ timeout: 120000 })
  await page.waitForLoadState('domcontentloaded')
  await page.waitForFunction(() => Boolean(window.__store), null, { timeout: 60000 })
  await page.setViewportSize({ width: 1440, height: 900 })
  page.on('pageerror', (error) => report.pageErrors.push(String(error)))
  page.on('console', (message) => {
    if (message.type() === 'error') {
      report.consoleErrors.push(message.text())
    }
  })

  await page.evaluate(() => {
    const store = window.__store.getState()
    store.updateSettings?.({ uiLanguage: 'zh' })
    store.setRightSidebarOpen?.(true)
    const button = document.querySelector('[data-activity-item-id="network"]')
    if (button instanceof HTMLElement) {
      button.click()
      return
    }
    store.setRightSidebarTab?.('network')
  })
  await page.waitForSelector('[data-network-monitor-panel]', { timeout: 30000 })
  const stayInTerminal = page.getByRole('button', { name: '继续使用终端' })
  if (await stayInTerminal.count()) {
    await stayInTerminal.first().click()
    await page.waitForTimeout(400)
  }
  await page.waitForTimeout(800)

  // Stop live broadcasts so a later snapshot push is not immediately overwritten.
  await page.evaluate(() => window.api.networkMonitor.setNetworkMonitorActive(false))
  await page.waitForTimeout(400)

  await pushSnapshot(app, activeSnapshot)
  await page.waitForFunction(
    () =>
      document.querySelector('[data-network-agent="claude"]') &&
      document.querySelector('[data-network-agent="codex"]') &&
      !document.querySelector('[data-network-agent="grok"]') &&
      !document.querySelector('[data-network-agent="cursor"]') &&
      !document.querySelector('[data-network-agent="deepseek"]'),
    null,
    { timeout: 10000 }
  )
  const activeAgents = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-network-agent]')).map((row) =>
      row.getAttribute('data-network-agent')
    )
  )
  report.assertions.activeAgents = activeAgents
  if (activeAgents.join(',') !== 'claude,codex') {
    throw new Error(`expected claude,codex, saw ${activeAgents.join(',')}`)
  }
  await page
    .locator('[data-network-monitor-panel]')
    .screenshot({ path: path.join(outDir, '01-only-online-agents.png') })

  const emptyText = '当前还没有智能体产生联网活动，开始对话后会自动显示'
  await pushSnapshot(app, idleSnapshot)
  await page.waitForFunction(
    (text) =>
      document.querySelectorAll('[data-network-agent]').length === 0 &&
      document.querySelector('[data-network-agent-empty]')?.textContent?.includes(text),
    emptyText,
    { timeout: 10000 }
  )
  await page
    .locator('[data-network-monitor-panel]')
    .screenshot({ path: path.join(outDir, '02-empty-state.png') })
  report.assertions.emptyText = emptyText
  report.ok = true
} catch (error) {
  report.fatal = String(error?.stack ?? error)
  report.ok = false
  if (app) {
    const page = app.windows()[0]
    if (page) {
      report.assertions.panelText = await page
        .evaluate(
          () =>
            document.querySelector('[data-network-monitor-panel]')?.textContent?.slice(0, 800) ??
            null
        )
        .catch(() => null)
      await page.screenshot({ path: path.join(outDir, 'debug-panel.png') }).catch(() => {})
    }
  }
} finally {
  if (app) {
    await app.close().catch(() => {})
  }
  rmSync(userDataDir, { recursive: true, force: true })
  writeFileSync(path.join(outDir, 'harness-report.json'), `${JSON.stringify(report, null, 2)}\n`)
}
console.log(
  JSON.stringify({ ok: report.ok, fatal: report.fatal, assertions: report.assertions }, null, 2)
)
if (!report.ok) {
  process.exit(1)
}
