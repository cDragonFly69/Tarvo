import { spawn } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'

const evidence = resolve('docs/reports/assets/2026-12-06-optical-chat')
const profile = await mkdtemp(join(tmpdir(), 'tavro-optical-check-'))
const app = resolve('.dravion/optical-chat/package/mac-arm64/Tavro.app/Contents/MacOS/Tavro')
const result = {
  viewport: { width: 1100, height: 760 },
  isolatedProfile: true,
  backgroundLaunch: true
}
let browser
let child
let logs = ''
let activePage
process.once('SIGTERM', () => {
  if (child) {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch (error) {
      result.cleanupError = String(error)
    }
  }
  result.passed = false
  result.error = 'External timeout terminated validation; candidate process group was stopped.'
  rmSync(profile, { recursive: true, force: true })
  writeFileSync(join(evidence, 'candidate-runtime.json'), `${JSON.stringify(result, null, 2)}\n`)
  process.exit(124)
})
try {
  child = spawn(
    app,
    ['--remote-debugging-port=0', '--no-first-run', `--user-data-dir=${profile}`],
    {
      env: {
        ...process.env,
        HOME: profile,
        TAVRO_BACKGROUND_LAUNCH: '1',
        TAVRO_USER_DATA_PATH: profile,
        TAVRO_E2E_USER_DATA_DIR: profile,
        TAVRO_E2E_HOME_DIR: profile
      },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe']
    }
  )
  const endpoint = await new Promise((resolveEndpoint, reject) => {
    const timer = setTimeout(() => reject(new Error('No CDP endpoint after 45 seconds')), 45000)
    child.on('error', reject)
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`Candidate exited: ${code}`))
    })
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk) => {
        logs += chunk.toString()
        const match = logs.match(/DevTools listening on (ws:\/\/[^\s]+)/)
        if (match) {
          clearTimeout(timer)
          resolveEndpoint(match[1])
        }
      })
    }
  })
  browser = await chromium.connectOverCDP(endpoint)
  const context = browser.contexts()[0]
  let page
  const deadline = Date.now() + 45000
  while (!page && Date.now() < deadline) {
    page = context.pages().find((p) => p.url().includes('/renderer/index.html'))
    if (!page) {
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  result.targets = context.pages().map((p) => p.url())
  if (!page) {
    throw new Error('Main renderer index.html was not created within 45 seconds')
  }
  activePage = page
  result.consoleErrors = []
  page.on('pageerror', (error) => result.consoleErrors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') {
      result.consoleErrors.push(message.text().slice(0, 1000))
    }
  })
  page.setDefaultTimeout(20000)
  await page.setViewportSize(result.viewport)
  await page.waitForFunction(() => Boolean(window.api?.settings?.get))
  const readout = await page.evaluate(async () => {
    const original = await window.api.settings.get()
    await window.api.settings.set({
      nativeChatOpticalEffects: false,
      nativeChatPixelCompanion: false
    })
    const disabled = await window.api.settings.get()
    await window.api.settings.set({
      nativeChatOpticalEffects: true,
      nativeChatPixelCompanion: true
    })
    const enabled = await window.api.settings.get()
    return {
      disabled: [disabled.nativeChatOpticalEffects, disabled.nativeChatPixelCompanion],
      enabled: [enabled.nativeChatOpticalEffects, enabled.nativeChatPixelCompanion],
      onboarding: Object.keys(window.api.onboarding ?? {}),
      originalTheme: original.theme
    }
  })
  result.settings = readout
  if (
    JSON.stringify(readout.disabled) !== '[false,false]' ||
    JSON.stringify(readout.enabled) !== '[true,true]'
  ) {
    throw new Error('Settings round trip failed')
  }
  result.install = await page.evaluate(
    (path) => window.api.plugins.install({ kind: 'local-path', path }),
    resolve('resources/plugins/launch/local.tavro-optical-themes')
  )
  result.themes = await page.evaluate(async () =>
    (await window.api.plugins.listThemes()).filter((theme) =>
      JSON.stringify(theme).includes('local.optical-studio')
    )
  )
  await page.evaluate(() =>
    window.api.settings.set({
      theme: 'dark',
      pluginAppThemeDark: 'plugin:local.optical-studio/slate-night',
      pluginAppThemeLight: 'plugin:local.optical-studio/frost-day'
    })
  )
  await page.reload()
  await page.waitForFunction(() => Boolean(window.api?.settings?.get))
  result.persisted = await page.evaluate(async () => {
    const s = await window.api.settings.get()
    return {
      optical: s.nativeChatOpticalEffects,
      companion: s.nativeChatPixelCompanion,
      dark: s.pluginAppThemeDark,
      light: s.pluginAppThemeLight
    }
  })
  await page.keyboard.press('Meta+,')
  await page.screenshot({ path: join(evidence, 'candidate-dark.png') })
  result.body = (await page.locator('body').innerText()).slice(0, 5000)
  result.passed =
    result.persisted.optical === true &&
    result.persisted.companion === true &&
    result.install.ok === true &&
    result.themes.length === 4
} catch (error) {
  result.passed = false
  result.error = error.stack
  if (browser) {
    result.finalTargets = browser.contexts().flatMap((c) => c.pages().map((p) => p.url()))
  }
  if (activePage) {
    result.failedPage = await activePage
      .evaluate(() => ({
        url: location.href,
        title: document.title,
        api: Object.keys(window.api ?? {}),
        text: document.body.innerText.slice(0, 3000)
      }))
      .catch((e) => ({ error: String(e) }))
    await activePage.screenshot({ path: join(evidence, 'candidate-startup.png') }).catch(() => {})
  }
  process.exitCode = 1
} finally {
  await Promise.race([browser?.close().catch(() => {}), new Promise((r) => setTimeout(r, 2000))])
  if (child && child.exitCode === null) {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {}
    await new Promise((r) => {
      child.once('exit', r)
      setTimeout(r, 3000)
    })
    if (child.exitCode === null) {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {}
    }
  }
  await writeFile(join(evidence, 'candidate-runtime.json'), `${JSON.stringify(result, null, 2)}\n`)
  await writeFile(resolve('.dravion/optical-chat/candidate-runtime.log'), logs)
  await rm(profile, { recursive: true, force: true })
  console.log(JSON.stringify(result))
}
