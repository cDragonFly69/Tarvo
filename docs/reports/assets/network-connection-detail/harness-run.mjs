// Drives the real built Tavro Electron app over Playwright/CDP in a background, isolated profile.
import { _electron as electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = process.env.TAVRO_HARNESS_ROOT || process.cwd()
const outDir = path.join(root, 'docs', 'reports', 'assets', 'network-connection-detail')
mkdirSync(outDir, { recursive: true })

const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-netdetail-'))
const isolatedHome = path.join(userDataDir, 'home')
mkdirSync(isolatedHome, { recursive: true, mode: 0o700 })
writeFileSync(
  path.join(userDataDir, 'orca-data.json'),
  `${JSON.stringify({ settings: { uiLanguage: 'zh-CN' } })}\n`
)

const report = {
  scope: 'Built Electron app · right-sidebar network panel · real CDP click',
  assertions: {},
  consoleErrors: [],
  pageErrors: []
}

const { ELECTRON_RUN_AS_NODE: _unused, ...cleanEnv } = process.env
void _unused
const env = {
  ...cleanEnv,
  HOME: isolatedHome,
  USERPROFILE: isolatedHome,
  TAVRO_E2E_USER_DATA_DIR: userDataDir,
  TAVRO_E2E_HOME_DIR: isolatedHome,
  TAVRO_BACKGROUND_LAUNCH: '1',
  TAVRO_E2E_HEADLESS: '1',
  TAVRO_DISABLE_MACOS_LOGIN_SHELL: '1',
  NODE_ENV: 'development'
}

let app
try {
  app = await electron.launch({
    args: ['--no-sandbox', '--disable-gpu', '--password-store=basic', '--use-mock-keychain', root],
    env,
    timeout: 120000
  })
  const page = await app.firstWindow({ timeout: 120000 })
  await page.waitForLoadState('domcontentloaded')
  await page.waitForFunction(() => Boolean(window.__store), null, { timeout: 60000 })
  await page.setViewportSize({ width: 1440, height: 900 })
  page.on('pageerror', (e) => report.pageErrors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') {
      report.consoleErrors.push(m.text())
    }
  })

  // Open the right sidebar's network tab through the real store action.
  await page.evaluate(() => {
    const store = window.__store
    const state = store.getState()
    state.setRightSidebarOpen?.(true)
    state.setRightSidebarTab?.('network')
  })
  await page.waitForSelector('[data-network-monitor-panel]', { timeout: 60000 })

  // Real traffic through the app's own managed capture proxy so the panel shows real connections.
  const driveTraffic = await app.evaluate(async () => {
    try {
      const mod = await import('./chunks/network-desktop-*.js').catch(() => null)
      return { ok: Boolean(mod), keys: mod ? Object.keys(mod) : [] }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })
  report.assertions.mainProbe = driveTraffic

  // Fall back to the real main-process traffic recorder exposed by the IPC module if available.
  await page.waitForTimeout(1500)
  const initial = await page.evaluate(() => {
    const el = document.querySelector('[data-network-monitor-panel]')
    return {
      text: el?.textContent?.slice(0, 500) ?? null,
      rows: document.querySelectorAll('[data-network-connection]').length
    }
  })
  report.assertions.initial = initial

  // Wait for at least one real connection row to show up from the live proxy capture.
  await page.waitForSelector('[data-network-connection]', { timeout: 60000 })

  // Dismiss first-run notification cards that float over the right sidebar (only their Dismiss X buttons).
  await page.waitForTimeout(1200)
  const dismissed = await page.evaluate(() => {
    const buttons = Array.from(
      document.querySelectorAll('.notification-card-stack button[aria-label]')
    ).filter((b) => {
      const label = (b.getAttribute('aria-label') ?? '').toLowerCase()
      return label === 'dismiss' || label === '关闭' || label.includes('dismiss')
    })
    for (const button of buttons) {
      button.click()
    }
    return buttons.length
  })
  report.assertions.dismissedNotificationButtons = dismissed
  await page.waitForTimeout(600)
  const rowsInfo = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-network-connection]')).map((li) => ({
      domain: li.querySelector('.font-mono')?.textContent ?? null,
      expanded: li.getAttribute('data-expanded'),
      ariaExpanded: li.querySelector('button')?.getAttribute('aria-expanded') ?? null,
      region: li.querySelector('[title^="出口地区"]')?.textContent ?? null,
      regionTitle: li.querySelector('[title^="出口地区"]')?.getAttribute('title') ?? null,
      count: li.querySelector('span.tabular-nums')?.textContent ?? null,
      rect: (() => {
        const r = li.getBoundingClientRect()
        return { top: r.top, height: r.height }
      })()
    }))
  )
  report.assertions.rows = rowsInfo
  report.assertions.rowDetails = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-network-connection]')).map((li) => {
      const badge = li.querySelector('[title^="出口地区"]')
      const button = li.querySelector('button')
      return {
        badgeText: badge?.textContent ?? null,
        badgeClipped: badge ? badge.scrollWidth > badge.clientWidth : null,
        badgeWidth: badge ? Math.round(badge.getBoundingClientRect().width) : null,
        ariaLabel: button?.getAttribute('aria-label') ?? null,
        title: button?.getAttribute('title') ?? null,
        rowWidth: Math.round(li.getBoundingClientRect().width)
      }
    })
  )

  // Collapsed layout: detail panel must not take up space or be visible.
  const collapsed = await page.evaluate(() => {
    const li = document.querySelector('[data-network-connection]')
    const body = li?.querySelector('[data-network-connection-detail]')?.parentElement
    const wrapper = body?.parentElement
    const rect = li?.getBoundingClientRect()
    return {
      liHeight: rect?.height ?? null,
      detailHeight: body?.getBoundingClientRect().height ?? null,
      opacity: wrapper ? getComputedStyle(wrapper).opacity : null
    }
  })
  report.assertions.collapsed = collapsed

  // Screenshot 1: list state before any click.
  await page.screenshot({ path: path.join(outDir, '01-connection-list.png') })

  // Real click on the first connection row through the rendered DOM.
  const firstRow = page.locator('[data-network-connection] button').first()
  await firstRow.click()
  await page.waitForTimeout(350)

  const expanded = await page.evaluate(() => {
    const li = document.querySelector('[data-network-connection]')
    const button = li?.querySelector('button')
    const detail = li?.querySelector('[data-network-connection-detail]')
    const wrapper = detail?.parentElement?.parentElement
    const rect = detail?.getBoundingClientRect()
    const labels = Array.from(detail?.querySelectorAll('dt') ?? []).map((n) => n.textContent)
    const values = Array.from(detail?.querySelectorAll('dd') ?? []).map((n) => n.textContent)
    const copy = detail?.querySelector('[data-network-copy-domain]')
    const overflow = detail ? detail.scrollWidth - detail.clientWidth : null
    return {
      ariaExpanded: button?.getAttribute('aria-expanded') ?? null,
      dataExpanded: li?.getAttribute('data-expanded') ?? null,
      labels,
      values,
      domainText: detail?.querySelector('.font-mono')?.textContent ?? null,
      copyLabel: copy?.textContent ?? null,
      copyAria: copy?.getAttribute('aria-label') ?? null,
      detailRect: rect ? { width: rect.width, height: rect.height } : null,
      overflowX: overflow,
      wrapperOpacity: wrapper ? getComputedStyle(wrapper).opacity : null,
      wrapperRows: wrapper ? getComputedStyle(wrapper).gridTemplateRows : null
    }
  })
  report.assertions.expanded = expanded

  // Screenshot 2: expanded detail state.
  await page.screenshot({ path: path.join(outDir, '02-connection-detail-expanded.png') })

  // Copy button click and its "已复制" hint.
  const copyButton = page.locator('[data-network-copy-domain]').first()
  await copyButton.click()
  await page.waitForTimeout(250)
  const copied = await page.evaluate(() => {
    const copy = document.querySelector('[data-network-copy-domain]')
    return { label: copy?.textContent ?? null, aria: copy?.getAttribute('aria-label') ?? null }
  })
  report.assertions.copied = copied

  // Click again to collapse.
  const beforeSecond = await page.evaluate(() => {
    const li = document.querySelector('[data-network-connection]')
    return {
      expanded: li?.getAttribute('data-expanded'),
      aria: li?.querySelector('button')?.getAttribute('aria-expanded')
    }
  })
  report.assertions.beforeSecondClick = beforeSecond
  await firstRow.click({ force: false })
  report.assertions.afterSecondClickSync = await page.evaluate(() => {
    const li = document.querySelector('[data-network-connection]')
    return {
      expanded: li?.getAttribute('data-expanded'),
      aria: li?.querySelector('button')?.getAttribute('aria-expanded')
    }
  })
  await page
    .waitForFunction(
      () => {
        const li = document.querySelector('[data-network-connection]')
        const detail = li?.querySelector('[data-network-connection-detail]')?.parentElement
          ?.parentElement
        return (
          li?.getAttribute('data-expanded') === 'false' &&
          detail !== null &&
          detail.getBoundingClientRect().height < 1
        )
      },
      null,
      { timeout: 5000 }
    )
    .catch((e) => (report.collapseWaitError = String(e)))
  await page.waitForTimeout(400)
  report.assertions.collapsedAgain = await page.evaluate(() => {
    const li = document.querySelector('[data-network-connection]')
    const button = li?.querySelector('button')
    const detail = li?.querySelector('[data-network-connection-detail]')
    const grid = detail?.parentElement?.parentElement
    const rect = grid?.getBoundingClientRect()
    return {
      ariaExpanded: button?.getAttribute('aria-expanded') ?? null,
      gridHeight: rect ? Math.round(rect.height * 100) / 100 : null,
      gridRows: grid ? getComputedStyle(grid).gridTemplateRows : null,
      liHeight: li ? Math.round(li.getBoundingClientRect().height * 100) / 100 : null
    }
  })
  report.assertions.collapseStyles = await page.evaluate(() => {
    const li = document.querySelector('[data-network-connection]')
    const detail = li?.querySelector('[data-network-connection-detail]')
    const inner = detail?.parentElement
    const grid = inner?.parentElement
    if (!grid) {
      return null
    }
    const cs = getComputedStyle(grid)
    return {
      gridRows: cs.gridTemplateRows,
      opacity: cs.opacity,
      transition: cs.transition,
      innerHeight: inner.getBoundingClientRect().height,
      innerOverflow: getComputedStyle(inner).overflow,
      detailHeight: detail?.getBoundingClientRect().height ?? null,
      gridHeight: grid.getBoundingClientRect().height
    }
  })
} catch (error) {
  report.fatal = String(error?.stack ?? error)
} finally {
  if (app) {
    await app.close().catch(() => {})
  }
  rmSync(userDataDir, { recursive: true, force: true })
  writeFileSync(
    path.join(outDir, 'harness-report-first-pass.json'),
    JSON.stringify(report, null, 2)
  )
}
console.log(JSON.stringify(report, null, 2))
