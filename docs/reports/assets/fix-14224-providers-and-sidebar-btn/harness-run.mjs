// Opens a real workspace in the built Electron app and screenshots the floating sidebar toggle and providers.
import { _electron as electron } from 'playwright-core'
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = process.env.TAVRO_HARNESS_ROOT || process.cwd()
const outDir = path.join(root, 'docs', 'reports', 'assets', 'fix-14224-providers-and-sidebar-btn')
mkdirSync(outDir, { recursive: true })

const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-fix-14224-'))
const isolatedHome = path.join(userDataDir, 'home')
const folderPath = path.join(userDataDir, 'workspace')
mkdirSync(isolatedHome, { recursive: true, mode: 0o700 })
mkdirSync(folderPath, { recursive: true })
writeFileSync(
  path.join(userDataDir, 'orca-data.json'),
  `${JSON.stringify({
    settings: { uiLanguage: 'zh', theme: 'dark' },
    onboarding: { flowVersion: 4, closedAt: 1, outcome: 'completed', lastCompletedStep: 5 },
    ui: {
      rightSidebarOpen: false,
      worktreeCardsIntroNoticeSeen: true,
      featureTipsSeenIds: [
        'chat-ui-here',
        'bots-teammate',
        'agent-session-search',
        'tavro-cli',
        'cmd-j-palette',
        'voice-dictation'
      ],
      contextualToursAutoEligible: false
    }
  })}\n`
)

const report = {
  scope: 'Built Electron app · floating workspace sidebar toggle and provider list',
  assertions: {},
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

const stepLog = path.join(outDir, 'harness-steps.log')
writeFileSync(stepLog, '')
function step(message) {
  const line = `${new Date().toISOString()} ${message}\n`
  appendFileSync(stepLog, line)
  process.stdout.write(line)
}

const watchdog = setTimeout(() => {
  step('watchdog: forcing exit')
  process.exit(2)
}, 40000)
watchdog.unref()

async function withTimeout(label, ms, work) {
  let timer
  try {
    return await Promise.race([
      work(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timeout ${label} after ${ms}ms`)), ms)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

let app
try {
  step('launching')
  app = await withTimeout('electron.launch', 90000, () =>
    electron.launch({
      args: [
        '--password-store=basic',
        '--use-mock-keychain',
        root,
        '-ApplePersistenceIgnoreState',
        'YES'
      ],
      env,
      timeout: 90000
    })
  )
  step('launched')
  app.process()?.on('exit', (code, signal) => {
    step(`app exit code=${code} signal=${signal}`)
  })
  const page = await withTimeout('firstWindow', 60000, () => app.firstWindow({ timeout: 60000 }))
  step('window')
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed())
    win?.setContentSize(1440, 900)
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await withTimeout('store', 45000, () =>
    page.waitForFunction(() => Boolean(window.__store), null, { timeout: 45000 })
  )
  step('store')
  page.on('pageerror', (error) => report.pageErrors.push(String(error)))

  const stayInTerminal = page.getByRole('button', { name: '继续使用终端' })
  if (await stayInTerminal.count()) {
    await stayInTerminal.first().click()
  }

  step('creating workspace')
  const opened = await withTimeout('create-workspace', 30000, () =>
    page.evaluate(async (workspacePath) => {
      const store = window.__store.getState()
      store.updateSettings?.({ uiLanguage: 'zh', theme: 'dark' })
      const group = await store.createProjectGroup('验收工作区', 'local')
      if (!group) {
        return { ok: false, reason: 'createProjectGroup returned null' }
      }
      const created = await store.createFolderWorkspace(
        { projectGroupId: group.id, name: '验收工作区', folderPath: workspacePath },
        { runtimeEnvironmentId: null }
      )
      if (!created?.folderWorkspace?.id) {
        return { ok: false, reason: 'createFolderWorkspace failed', groupId: group.id }
      }
      store.setActiveView('terminal')
      store.setActiveFolderWorkspace(created.folderWorkspace.id)
      store.setRightSidebarOpen(false)
      const next = window.__store.getState()
      return {
        ok: true,
        id: created.folderWorkspace.id,
        activeWorktreeId: next.activeWorktreeId,
        activeView: next.activeView,
        rightSidebarOpen: next.rightSidebarOpen
      }
    }, folderPath)
  )
  step(`workspace ${JSON.stringify(opened)}`)
  report.assertions.workspace = opened
  if (!opened.ok) {
    throw new Error(opened.reason)
  }

  const placement = await withTimeout('toggle', 15000, () =>
    page.evaluate(() => {
      const button = Array.from(document.querySelectorAll('button')).find(
        (item) => item.getAttribute('aria-label') === '切换右侧边栏'
      )
      if (!(button instanceof HTMLElement)) {
        return {
          ok: false,
          labels: Array.from(document.querySelectorAll('button'))
            .map((item) => item.getAttribute('aria-label'))
            .filter(Boolean)
            .slice(0, 40)
        }
      }
      button.setAttribute('data-harness-toggle', 'closed')
      const rect = button.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      const style = getComputedStyle(button)
      return {
        ok: true,
        inWorkspaceShell: Boolean(button.closest('[data-workspace-shell-content]')),
        inTitlebar: Boolean(button.closest('.titlebar')),
        pointerEvents: style.pointerEvents,
        width: rect.width,
        height: rect.height,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        left: rect.left,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        hitIsButton: hit === button || button.contains(hit),
        hitTag: hit?.tagName ?? null
      }
    })
  )
  step(`toggle ${JSON.stringify(placement)}`)
  await page
    .evaluate(() => {
      const store = window.__store.getState()
      store.markWorktreeCardsIntroNoticeSeen?.()
    })
    .catch(() => {})
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const dismissed = await page.evaluate(() => {
      const labels = ['继续使用终端', '暂不', '知道了']
      const button = Array.from(document.querySelectorAll('button')).find((item) =>
        labels.includes((item.textContent ?? '').trim())
      )
      if (!(button instanceof HTMLElement)) {
        return null
      }
      button.click()
      return (button.textContent ?? '').trim()
    })
    step(`dismiss ${dismissed ?? 'none'}`)
    if (!dismissed) {
      break
    }
    await sleep(300)
  }
  if (!placement.ok) {
    throw new Error(`toggle missing: ${JSON.stringify(placement.labels)}`)
  }
  report.assertions.closedButton = placement
  if (!placement.inWorkspaceShell || placement.inTitlebar) {
    throw new Error(`toggle is not on the floating workspace bar: ${JSON.stringify(placement)}`)
  }
  if (!placement.hitIsButton || placement.pointerEvents === 'none') {
    throw new Error(`toggle is not clickable: ${JSON.stringify(placement)}`)
  }
  if (
    placement.left < 0 ||
    placement.top < 0 ||
    placement.right > placement.viewportWidth ||
    placement.bottom > placement.viewportHeight ||
    placement.width < 16 ||
    placement.height < 16
  ) {
    throw new Error(`toggle is clipped: ${JSON.stringify(placement)}`)
  }
  await sleep(400)
  await page.screenshot({ path: path.join(outDir, '01-right-sidebar-closed.png'), timeout: 15000 })
  step('shot closed')

  await page.evaluate(() => {
    const button = document.querySelector('[data-harness-toggle="closed"]')
    if (button instanceof HTMLElement) {
      button.click()
    }
  })
  await page.waitForFunction(() => window.__store.getState().rightSidebarOpen === true, null, {
    timeout: 5000
  })
  await page.waitForFunction(
    () => {
      const panel = document.querySelector('[data-sidebar-animated]')
      return Boolean(panel && panel.getBoundingClientRect().width > 200)
    },
    null,
    { timeout: 5000 }
  )
  await sleep(500)
  const openWidth = await page.evaluate(() => {
    const panel = document.querySelector('[data-sidebar-animated]')
    return panel ? Math.round(panel.getBoundingClientRect().width) : 0
  })
  report.assertions.opened = { rightSidebarOpen: true, widths: openWidth }
  await page.screenshot({ path: path.join(outDir, '02-right-sidebar-open.png'), timeout: 15000 })
  step('shot open')

  await withTimeout('open-settings', 8000, () =>
    page.evaluate(() => {
      const store = window.__store.getState()
      store.openSettingsPage()
      store.openSettingsTarget({ pane: 'accounts', repoId: null })
    })
  )
  step('settings opened')
  let sawOther = false
  for (let attempt = 0; attempt < 12 && !sawOther; attempt += 1) {
    const snapshot = await withTimeout('provider-scan', 5000, () =>
      page.evaluate(() => ({
        view: window.__store.getState().activeView,
        buttons: Array.from(document.querySelectorAll('button'))
          .map((button) => (button.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 48))
          .filter(Boolean)
          .slice(0, 24)
      }))
    )
    sawOther = snapshot.buttons.some((label) => /其他提供商（\d+）/.test(label))
    step(`settings scan ${attempt} ${JSON.stringify(snapshot)}`)
    if (!sawOther) {
      await sleep(400)
    }
  }
  if (!sawOther) {
    throw new Error('other providers button did not appear')
  }
  step('clicking other providers')
  const openedOthers = await withTimeout('click-others', 5000, () =>
    page.evaluate(() => {
      const other = Array.from(document.querySelectorAll('button')).find((button) =>
        /其他提供商（\d+）/.test(button.textContent ?? '')
      )
      other?.click()
      return other?.textContent ?? null
    })
  )
  step(`others clicked ${openedOthers}`)
  await sleep(300)
  const selectedGrok = await withTimeout('click-grok', 5000, () =>
    page.evaluate(() => {
      const grok = Array.from(document.querySelectorAll('button')).find(
        (button) => button.getAttribute('aria-label') === '选择 Grok'
      )
      grok?.click()
      return Boolean(grok)
    })
  )
  step(`grok clicked ${selectedGrok}`)
  await sleep(400)
  const listedBelow = await withTimeout('count-rows', 5000, () =>
    page.evaluate(() => {
      const rows = Array.from(
        document.querySelectorAll('[data-slot="t3-provider-row"][data-provider-id]')
      )
      return rows.map((row) => row.getAttribute('data-provider-id'))
    })
  )
  const otherLabel = await withTimeout('other-label', 5000, () =>
    page.evaluate(() => {
      const other = Array.from(document.querySelectorAll('button')).find((button) =>
        /其他提供商（\d+）/.test(button.textContent ?? '')
      )
      return other?.textContent ?? null
    })
  )
  report.assertions.providers = { openedOthers, selectedGrok, otherLabel, listedBelow }
  step(`provider rows ${JSON.stringify(listedBelow)} other=${otherLabel}`)
  const grokRows = listedBelow.filter((id) => id === 'grok')
  if (!selectedGrok || grokRows.length !== 1) {
    throw new Error(`Grok rendered ${grokRows.length} times: ${JSON.stringify(listedBelow)}`)
  }
  const shellBox = await withTimeout('shell-box', 5000, () =>
    page.evaluate(() => {
      // backdrop-filter layers capture as an empty plate in Electron screenshots.
      const backdrop = document.querySelector('[data-settings-modal-backdrop]')
      if (backdrop instanceof HTMLElement) {
        backdrop.style.setProperty('backdrop-filter', 'none')
        backdrop.style.setProperty('-webkit-backdrop-filter', 'none')
        backdrop.style.setProperty('background', 'rgba(0,0,0,0.45)')
      }
      const shell = document.querySelector('.settings-view-shell')
      // A hidden Electron window pauses settings-shell-enter at opacity 0.
      for (const node of [backdrop, shell]) {
        if (node instanceof HTMLElement) {
          for (const animation of node.getAnimations({ subtree: true })) {
            animation.finish()
          }
        }
      }
      const rect = shell?.getBoundingClientRect()
      const grok = document.querySelector('[data-provider-id="grok"]')
      const style = grok ? getComputedStyle(grok) : null
      const grokRect = grok?.getBoundingClientRect()
      return rect
        ? {
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            top: Math.round(rect.top),
            left: Math.round(rect.left),
            opacity: shell instanceof HTMLElement ? getComputedStyle(shell).opacity : null,
            grok: grokRect
              ? {
                  width: Math.round(grokRect.width),
                  height: Math.round(grokRect.height),
                  top: Math.round(grokRect.top),
                  left: Math.round(grokRect.left),
                  color: style?.color ?? null,
                  opacity: style?.opacity ?? null,
                  visibility: style?.visibility ?? null
                }
              : null
          }
        : null
    })
  )
  step(`settings shell ${JSON.stringify(shellBox)}`)
  if (!shellBox || shellBox.width < 400 || shellBox.height < 300) {
    throw new Error(`settings shell is not visible: ${JSON.stringify(shellBox)}`)
  }
  await sleep(200)
  const pngBase64 = await withTimeout('capture-page', 8000, () =>
    app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed())
      const image = await win?.capturePage()
      return image?.toPNG().toString('base64') ?? null
    })
  )
  if (!pngBase64) {
    throw new Error('BrowserWindow.capturePage returned nothing')
  }
  writeFileSync(path.join(outDir, '03-settings-providers.png'), Buffer.from(pngBase64, 'base64'))
  step('shot providers')
  report.ok = true
} catch (error) {
  report.fatal = String(error?.stack ?? error)
  report.ok = false
  if (app) {
    const page = app.windows()[0]
    if (page) {
      report.assertions.bodyText = await page
        .evaluate(() => document.body?.innerText?.slice(0, 1200) ?? null)
        .catch(() => null)
      await page.screenshot({ path: path.join(outDir, 'debug.png') }).catch(() => {})
    }
  }
} finally {
  if (app) {
    const child = app.process()
    await withTimeout('app.close', 4000, () => app.close()).catch((error) => {
      step(`close failed ${error}`)
    })
    if (child && child.exitCode === null) {
      child.kill('SIGKILL')
    }
  }
  rmSync(userDataDir, { recursive: true, force: true })
  writeFileSync(path.join(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
}

clearTimeout(watchdog)
console.log(
  JSON.stringify({ ok: report.ok, fatal: report.fatal, assertions: report.assertions }, null, 2)
)
process.exit(report.ok ? 0 : 1)
