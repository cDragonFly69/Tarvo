import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  _electron as electron,
  type ElectronApplication,
  type Page
} from '@stablyai/playwright-test'
import { closeElectronAppForE2E } from '../../../../tests/e2e/desktop/electron-fixtures/electron-process-shutdown'
import { getE2ECompletedOnboardingProfile } from '../../../../tests/e2e/desktop/electron-fixtures/e2e-completed-onboarding-profile'

const appPath = path.resolve(process.argv[2])
const evidence = process.argv[3]
  ? path.resolve(process.argv[3])
  : path.dirname(new URL(import.meta.url).pathname)
await mkdir(evidence, { recursive: true })
const temporary = await mkdtemp(path.join(tmpdir(), 'tavro-addons-ui-'))
const record: Record<string, unknown> = { passed: false, app: appPath, viewport: [1100, 800] }
const errors: string[] = []
const keepAlive = setInterval(() => {}, 1_000)
let app: ElectronApplication | undefined
let debugPage: Page | undefined
let failure: unknown
try {
  const profile = getE2ECompletedOnboardingProfile()
  await writeFile(
    path.join(temporary, 'orca-data.json'),
    JSON.stringify({
      ...profile,
      settings: {
        ...profile.settings,
        telemetry: { ...profile.settings.telemetry, optedIn: false }
      }
    })
  )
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
  debugPage = page
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 1100, height: 800 })
  await page.waitForFunction(() => Boolean(window.api?.settings?.set), undefined, {
    timeout: 15_000
  })
  await page.evaluate(() =>
    window.api.settings.set({
      uiLanguage: 'en',
      experimentalAppRail: true,
      showSkillsButton: true,
      showTasksButton: false,
      showAutomationsButton: false,
      showArtifactsButton: false,
      showMobileButton: false
    })
  )
  await page.reload()
  record.stage = 'open-skills'
  await page.locator('[data-app-rail-item="skills"]').click({ timeout: 15_000 })
  await page
    .getByText('gemini-frontend-design', { exact: true })
    .first()
    .waitFor({ timeout: 20_000 })
  await page
    .getByText(
      'Type / in chat ($ for Codex), select gemini-frontend-design, then describe your design.'
    )
    .waitFor()
  await page.getByPlaceholder('Search skills').fill('gemini-frontend-design')
  await page.getByText('Up to date', { exact: true }).first().waitFor({ timeout: 30_000 })
  await page
    .getByText('Scanning skills', { exact: true })
    .waitFor({ state: 'hidden', timeout: 30_000 })
  await page.screenshot({ path: path.join(evidence, 'packaged-skills.png') })
  record.skillCatalogVisible = true
  record.installedSkillReady = true
  record.stage = 'open-mcp-settings'
  await page.locator('[data-app-rail-item="account"]').click()
  await page.getByRole('menuitem', { name: /^Settings/ }).click()
  await page.getByText('MCP servers', { exact: true }).first().click({ timeout: 15_000 })
  record.stage = 'add-agy-fast'
  await page
    .getByRole('button', { name: 'Add a server', exact: true })
    .first()
    .click({ timeout: 15_000 })
  const row = page.locator('li').filter({ has: page.locator('[title="agy-fast"]') })
  await row.getByRole('button', { name: 'Add', exact: true }).click({ timeout: 15_000 })
  await page.getByText('agy-fast', { exact: true }).first().waitFor({ timeout: 15_000 })
  await page.locator('[role="dialog"][data-step]').waitFor({ state: 'hidden', timeout: 15_000 })
  await page.screenshot({ path: path.join(evidence, 'packaged-mcp-added.png') })
  record.mcpAddedWithoutCommandForm = true
  const visibleWindows = await app.evaluate(
    ({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().filter((window) => window.isVisible()).length
  )
  assert.equal(visibleWindows, 0)
  assert.deepEqual(errors, [])
  Object.assign(record, {
    passed: true,
    version: identity.version,
    visibleWindows,
    pageErrors: errors
  })
} catch (error) {
  failure = error
  record.error = error instanceof Error ? error.message : String(error)
  if (debugPage) {
    await debugPage.screenshot({ path: path.join(evidence, 'packaged-failure.png') })
    record.body = await debugPage.locator('body').innerText()
  }
} finally {
  await writeFile(
    path.join(evidence, 'packaged-smoke.json'),
    `${JSON.stringify(record, null, 2)}\n`
  )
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
clearInterval(keepAlive)
if (failure) {
  throw failure
}
