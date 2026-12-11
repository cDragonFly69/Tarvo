// Run from the repo root with an E2E renderer and the local Rust dev build.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const temp = realpathSync(mkdtempSync(join(tmpdir(), 'tavro-gh-ui-')))
const home = join(temp, 'home')
const marker = join(temp, 'approved')
mkdirSync(home)
writeFileSync(
  join(temp, 'orca-data.json'),
  JSON.stringify({
    settings: { uiLanguage: 'en' },
    onboarding: { flowVersion: 4, closedAt: 1, outcome: 'completed', lastCompletedStep: 5 },
    ui: { contextualToursAutoEligible: false }
  })
)
writeFileSync(
  join(temp, 'gh'),
  `#!/bin/sh
case "$1:$2" in
  --version:) echo 'gh version 2.105.0' ;;
  auth:status) test -f "$TAVRO_GH_TEST_MARKER" ;;
  auth:login)
    echo '! First copy your one-time code: ABCD-0123' >&2
    while ! test -f "$TAVRO_GH_TEST_MARKER"; do sleep 0.1; done ;;
  *) exit 1 ;;
esac
`,
  { mode: 0o700 }
)
const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  GH_CONFIG_DIR: join(home, 'gh'),
  PATH: `${temp}:${process.env.PATH}`,
  TAVRO_BACKGROUND_LAUNCH: '1',
  TAVRO_E2E_USER_DATA_DIR: temp,
  TAVRO_E2E_HOME_DIR: home,
  TAVRO_E2E_HEADLESS: '1',
  TAVRO_DISABLE_MACOS_LOGIN_SHELL: '1',
  TAVRO_RUST_RUNTIME_PATH: resolve('native/tavro-rust/target/debug/tavro-rust'),
  TAVRO_GH_TEST_MARKER: marker,
  NODE_ENV: 'development'
}
for (const key of [
  'ELECTRON_RUN_AS_NODE',
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GH_ENTERPRISE_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN'
]) {
  delete env[key]
}

let app
try {
  app = await _electron.launch({
    executablePath: resolve('node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    args: [
      '--password-store=basic',
      '--use-mock-keychain',
      process.cwd(),
      '-ApplePersistenceIgnoreState',
      'YES'
    ],
    env,
    timeout: 15_000
  })
  const page = await app.firstWindow({ timeout: 15_000 })
  await page.setViewportSize({ width: 1100, height: 830 })
  await page.waitForFunction(() => Boolean(window.__store?.getState().settings), undefined, {
    timeout: 8_000
  })
  const isolation = await app.evaluate(({ app, BrowserWindow }) => ({
    home: app.getPath('home'),
    visible: BrowserWindow.getAllWindows().some((window) => window.isVisible())
  }))
  assert.deepEqual(isolation, { home, visible: false })
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('shell:openUrl')
    ipcMain.handle('shell:openUrl', (_event, url) => {
      globalThis.__loginTestTarget = url
    })
  })
  await page.evaluate(() => {
    const store = window.__store.getState()
    store.openSettingsTarget({ pane: 'integrations', repoId: null })
    store.openSettingsPage()
  })
  const login = page.getByRole('button', { name: 'Sign in to GitHub', exact: true })
  await login.click({ timeout: 8_000 })
  await page.getByRole('status').filter({ hasText: 'ABCD-0123' }).waitFor({ timeout: 8_000 })
  await page.waitForFunction(() => document.body.innerText.includes('Copy code'))
  assert.equal(
    await app.evaluate(() => globalThis.__loginTestTarget),
    'https://github.com/login/device'
  )
  await page.screenshot({
    path: new URL('./device-code.png', import.meta.url).pathname,
    animations: 'disabled',
    timeout: 5_000
  })
  writeFileSync(marker, 'approved')
  await page.waitForFunction(
    () => window.__store.getState().preflightStatus?.gh?.authenticated === true,
    undefined,
    {
      timeout: 8_000
    }
  )
  await login.waitFor({ state: 'hidden', timeout: 8_000 })
  console.log('PASS hidden Tavro: device code, GitHub URL, connection refresh')
} finally {
  if (app) {
    await app.close()
  }
  rmSync(temp, { recursive: true, force: true })
}
