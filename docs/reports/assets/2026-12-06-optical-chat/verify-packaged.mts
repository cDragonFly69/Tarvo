import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron as electron, type ElectronApplication } from '@stablyai/playwright-test'
import { closeElectronAppForE2E } from '../../../../tests/e2e/desktop/electron-fixtures/electron-process-shutdown'

const appPath = path.resolve(process.argv[2])
const evidence = path.resolve('docs/reports/assets/2026-12-06-optical-chat')
const temporary = await mkdtemp(path.join(tmpdir(), 'tavro-optical-runtime-'))
const record: Record<string, unknown> = { passed: false, app: appPath, isolatedProfile: true }
let app: ElectronApplication | undefined
let failure: unknown
const keepAlive = setInterval(() => {}, 1000)
try {
  const env = { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  app = await electron.launch({
    executablePath: path.join(appPath, 'Contents/MacOS/Tavro'),
    args: [`--user-data-dir=${temporary}`],
    env,
    timeout: 20_000
  })
  record.identity = await app.evaluate(({ app, BrowserWindow }) => ({
    version: app.getVersion(),
    userData: app.getPath('userData'),
    visibleWindows: BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length
  }))
  const page = await app.firstWindow({ timeout: 15_000 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1100, height: 760 })
  await page.waitForFunction(() => Boolean(window.api?.settings?.get), undefined, {
    timeout: 15_000
  })
  record.settings = await page.evaluate(async () => {
    await window.api.settings.set({
      nativeChatOpticalEffects: false,
      nativeChatPixelCompanion: false
    })
    const off = await window.api.settings.get()
    await window.api.settings.set({
      nativeChatOpticalEffects: true,
      nativeChatPixelCompanion: true
    })
    const on = await window.api.settings.get()
    return {
      off: [off.nativeChatOpticalEffects, off.nativeChatPixelCompanion],
      on: [on.nativeChatOpticalEffects, on.nativeChatPixelCompanion]
    }
  })
  assert.deepEqual(record.settings, { off: [false, false], on: [true, true] })
  record.install = await page.evaluate(
    (p) => window.api.plugins.install({ kind: 'local-path', path: p }),
    path.resolve('resources/plugins/launch/local.tavro-optical-themes')
  )
  assert.equal((record.install as { ok: boolean }).ok, true)
  const install = record.install as { consentFingerprint: string }
  record.plugins = await page.evaluate(
    (fingerprint) =>
      window.api.plugins.consent({
        pluginKey: 'local.optical-studio',
        reviewedFingerprint: fingerprint,
        decision: 'approve'
      }),
    install.consentFingerprint
  )
  const themes = await page.evaluate(async () =>
    (await window.api.plugins.listThemes()).filter((t) =>
      JSON.stringify(t).includes('local.optical-studio')
    )
  )
  record.themes = themes
  assert.equal(themes.length, 4)
  await page.evaluate(() =>
    window.api.settings.set({
      theme: 'dark',
      pluginAppThemeDark: 'plugin:local.optical-studio/slate-night',
      pluginAppThemeLight: 'plugin:local.optical-studio/frost-day'
    })
  )
  await page.reload()
  await page.waitForFunction(() => Boolean(window.api?.settings?.get), undefined, {
    timeout: 15_000
  })
  record.persisted = await page.evaluate(async () => {
    const s = await window.api.settings.get()
    return [s.nativeChatOpticalEffects, s.nativeChatPixelCompanion]
  })
  assert.deepEqual(record.persisted, [true, true])
  await page.waitForFunction(
    () => document.documentElement.style.getPropertyValue('--background') === '#101218',
    undefined,
    { timeout: 15_000 }
  )
  record.themePaint = await page.evaluate(() => ({
    background: document.documentElement.style.getPropertyValue('--background'),
    wallpaper: document.documentElement.style.getPropertyValue('--tavro-theme-background-image')
  }))
  await page.screenshot({ path: path.join(evidence, 'candidate-startup-verified.png') })
  assert.deepEqual(errors, [])
  record.visibleWindows = await app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length
  )
  assert.equal(record.visibleWindows, 0)
  Object.assign(record, { passed: true, pageErrors: errors })
} catch (error) {
  failure = error
  record.error = error instanceof Error ? error.stack : String(error)
} finally {
  await writeFile(
    path.join(evidence, 'packaged-runtime.json'),
    `${JSON.stringify(record, null, 2)}\n`
  )
  if (app) {
    const child = app.process()
    await closeElectronAppForE2E(app, { cleanupDaemonsForUserDataDir: temporary })
    record.processExited = child.exitCode !== null || child.signalCode !== null
  }
  await rm(temporary, { recursive: true, force: true })
  record.temporaryRemoved = true
  await writeFile(
    path.join(evidence, 'packaged-runtime.json'),
    `${JSON.stringify(record, null, 2)}\n`
  )
}
clearInterval(keepAlive)
console.log(JSON.stringify(record))
if (failure) {
  throw failure
}
