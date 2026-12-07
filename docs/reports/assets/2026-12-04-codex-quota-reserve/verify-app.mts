import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, type ElectronApplication } from '@stablyai/playwright-test'
import {
  createElectronHomeIsolation,
  assertElectronResolvedIsolatedHome
} from '../../../../tests/e2e/desktop/electron-fixtures/electron-home-isolation'
import { closeElectronAppForE2E } from '../../../../tests/e2e/desktop/electron-fixtures/electron-process-shutdown'
import { getE2ECompletedOnboardingProfile } from '../../../../tests/e2e/desktop/electron-fixtures/e2e-completed-onboarding-profile'

const evidence = process.argv[3] ? resolve(process.argv[3]) : import.meta.dirname
const appPath = resolve(process.argv[2]!)
const receipt = JSON.parse(readFileSync(join(evidence, 'package-result.json'), 'utf8'))
assert.equal(appPath, receipt.app)
assert.equal(receipt.passed, true)
const profile = mkdtempSync(join(tmpdir(), 'tavro-quota-package-smoke-'))
const isolation = createElectronHomeIsolation({
  inheritedEnv: { PATH: process.env.PATH, TMPDIR: tmpdir(), LANG: 'zh_CN.UTF-8' },
  launchEnv: {},
  extraEnv: {},
  userDataDir: profile
})
const seed = getE2ECompletedOnboardingProfile()
writeFileSync(
  join(profile, 'orca-data.json'),
  JSON.stringify({ ...seed, settings: { ...seed.settings, theme: 'dark', uiLanguage: 'zh' } })
)
const record: Record<string, unknown> = {
  passed: false,
  app: appPath,
  version: receipt.version,
  appAsarSha256: receipt.appAsarSha256,
  viewport: { width: 1440, height: 960 },
  isolatedProfile: true,
  usedRealModel: false
}
const errors: string[] = []
let app: ElectronApplication | undefined
try {
  app = await _electron.launch({
    executablePath: join(appPath, 'Contents/MacOS/Tavro'),
    args: ['--password-store=basic', '--use-mock-keychain', '-ApplePersistenceIgnoreState', 'YES'],
    env: {
      ...isolation.env,
      TAVRO_USER_DATA_PATH: profile,
      TAVRO_BACKGROUND_LAUNCH: '1',
      TAVRO_E2E_HEADLESS: '1',
      NODE_ENV: 'production'
    },
    timeout: 45_000
  })
  const identity = await app.evaluate(({ app }) => ({
    name: app.getName(),
    version: app.getVersion(),
    packaged: app.isPackaged,
    home: app.getPath('home'),
    profile: app.getPath('userData')
  }))
  assert.equal(identity.packaged, true)
  assert.equal(identity.version, receipt.version)
  assertElectronResolvedIsolatedHome(identity.home, isolation)
  assert.equal(resolve(identity.profile), resolve(profile))
  record.identity = { name: identity.name, version: identity.version, packaged: true }
  const page = await app.firstWindow({ timeout: 45_000 })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.waitForFunction(
    () => Boolean(window.api?.updater && document.body.innerText.trim()),
    undefined,
    { timeout: 30_000 }
  )
  assert.equal(await page.evaluate(() => window.api.updater.getVersion()), receipt.version)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(evidence, 'packaged-startup.png'), animations: 'disabled' })
  record.windows = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((window) => ({
      visible: window.isVisible(),
      focused: window.isFocused(),
      destroyed: window.isDestroyed()
    }))
  )
  assert.ok(Array.isArray(record.windows) && record.windows.length > 0)
  assert.ok(record.windows.every((window) => !window.visible && !window.focused))
  assert.deepEqual(errors, [])
  record.passed = true
} catch (error) {
  record.failure = String(error)
  process.exitCode = 1
} finally {
  if (app) {
    const child = app.process()
    await closeElectronAppForE2E(app, { cleanupDaemonsForUserDataDir: profile })
    record.processExited = child.exitCode !== null || child.signalCode !== null
  }
  rmSync(profile, { recursive: true, force: true })
  record.profileRemoved = !existsSync(profile)
  record.errors = errors
  writeFileSync(join(evidence, 'packaged-startup.json'), `${JSON.stringify(record, null, 2)}\n`)
  console.log(JSON.stringify(record))
}
