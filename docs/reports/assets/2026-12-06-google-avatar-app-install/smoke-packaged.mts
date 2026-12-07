import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron as electron, type ElectronApplication } from '@stablyai/playwright-test'
import { closeElectronAppForE2E } from '../../../../tests/e2e/desktop/electron-fixtures/electron-process-shutdown'

const appPath = path.resolve(process.argv[2])
const evidence = path.resolve(process.argv[3])
const temporary = await mkdtemp(path.join(tmpdir(), 'tavro-avatar-install-smoke-'))
const record: Record<string, unknown> = { passed: false, app: appPath, isolatedProfile: true }
const pageErrors: string[] = []
let app: ElectronApplication | undefined
let failure: unknown
try {
  const env = { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  app = await electron.launch({
    executablePath: path.join(appPath, 'Contents/MacOS/Tavro'),
    args: [`--user-data-dir=${temporary}`],
    env,
    timeout: 20_000
  })
  const identity = await app.evaluate(({ app, BrowserWindow }) => ({
    version: app.getVersion(),
    userData: app.getPath('userData'),
    visibleWindows: BrowserWindow.getAllWindows().filter((window) => window.isVisible()).length
  }))
  assert.equal(await realpath(identity.userData), await realpath(temporary))
  assert.equal(identity.visibleWindows, 0)
  const page = await app.firstWindow({ timeout: 15_000 })
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.waitForLoadState('domcontentloaded')
  await page.waitForFunction(
    () => Boolean(document.querySelector('#root')?.childElementCount),
    undefined,
    { timeout: 15_000 }
  )
  await page.setViewportSize({ width: 1100, height: 720 })
  const visibleWindows = await app.evaluate(
    ({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().filter((window) => window.isVisible()).length
  )
  assert.equal(visibleWindows, 0)
  assert.deepEqual(pageErrors, [])
  await page.screenshot({ path: path.join(evidence, 'packaged-startup.png') })
  Object.assign(record, {
    passed: true,
    version: identity.version,
    visibleWindows,
    rendererLoaded: true,
    pageErrors
  })
} catch (error) {
  failure = error
  record.error = error instanceof Error ? error.message : String(error)
} finally {
  if (app) {
    const process = app.process()
    await closeElectronAppForE2E(app, { cleanupDaemonsForUserDataDir: temporary })
    record.processExited = process.exitCode !== null || process.signalCode !== null
    assert.equal(record.processExited, true)
  }
  await rm(temporary, { recursive: true, force: true })
  record.temporaryRemoved = true
  await writeFile(
    path.join(evidence, 'packaged-smoke.json'),
    `${JSON.stringify(record, null, 2)}\n`
  )
}
console.log(JSON.stringify(record))
if (failure) {
  throw failure
}
