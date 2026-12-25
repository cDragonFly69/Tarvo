import { _electron as electron, expect, test, type Page } from '@stablyai/playwright-test'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  assertElectronResolvedIsolatedHome,
  createElectronHomeIsolation
} from '../electron-fixtures/electron-home-isolation'
import { getTavroElectronLaunchArgs } from '../electron-fixtures/electron-launch-args'
import { closeElectronAppForE2E } from '../electron-fixtures/electron-process-shutdown'
import { getE2ECompletedOnboardingProfile } from '../electron-fixtures/e2e-completed-onboarding-profile'

function git(cwd: string, args: string[]): void {
  execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' })
}

async function seedRepo(root: string): Promise<string> {
  const repo = join(root, 'pipeline-repo')
  await mkdir(repo, { recursive: true })
  git(repo, ['init', '-b', 'main'])
  git(repo, ['config', 'user.email', 'pipeline@example.com'])
  git(repo, ['config', 'user.name', 'Pipeline Test'])
  git(repo, ['config', 'commit.gpgsign', 'false'])
  await writeFile(join(repo, 'README.md'), 'hello\n')
  git(repo, ['add', '--', 'README.md'])
  git(repo, ['commit', '-m', 'init'])
  await writeFile(join(repo, 'README.md'), 'hello\nworld\n')
  await writeFile(join(repo, 'notes.txt'), 'one\n')
  return repo
}

async function openPipeline(page: Page, repo: string): Promise<void> {
  await page.evaluate((path) => {
    window.location.hash = `#git-pipeline-preview?path=${encodeURIComponent(path)}`
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  }, repo)
  await page.locator('[data-git-pipeline-trigger]').click()
  await expect(page.locator('[data-git-pipeline-popover]')).toBeVisible()
}

test('git pipeline popover opens and closes in Electron', async () => {
  const mainPath = resolve('out/main/index.js')
  await expect(
    import('node:fs/promises').then((fs) => fs.access(mainPath))
  ).resolves.toBeUndefined()
  const profile = await realpath(await mkdtemp(join(tmpdir(), 'tavro-git-pipeline-')))
  const repo = await seedRepo(profile)
  const settings = getE2ECompletedOnboardingProfile()
  await writeFile(
    join(profile, 'orca-data.json'),
    JSON.stringify({
      ...settings,
      settings: {
        ...settings.settings,
        uiLanguage: 'zh',
        automaticUpdates: false,
        telemetry: { ...settings.settings.telemetry, optedIn: false }
      }
    })
  )
  const isolation = createElectronHomeIsolation({
    userDataDir: profile,
    inheritedEnv: { PATH: process.env.PATH },
    launchEnv: {},
    extraEnv: {
      NODE_ENV: 'development',
      TAVRO_BACKGROUND_LAUNCH: '1',
      TAVRO_E2E_HEADLESS: '1',
      TAVRO_E2E_GIT_PIPELINE: '1',
      TAVRO_TELEMETRY_DISABLED: '1',
      TAVRO_RUST_RUNTIME_PATH: resolve(
        'native/tavro-rust/.build',
        `${process.platform}-${process.arch}`,
        'tavro-rust'
      )
    }
  })
  const pageErrors: string[] = []
  const app = await electron.launch({
    args: ['--disable-background-networking', ...getTavroElectronLaunchArgs(mainPath, false)],
    env: {
      ...isolation.env,
      APPDATA: join(isolation.isolatedHome, 'AppData', 'Roaming'),
      LOCALAPPDATA: join(isolation.isolatedHome, 'AppData', 'Local')
    }
  })
  try {
    const runtime = await app.evaluate(({ app: electronApp }) => electronApp.getPath('home'))
    assertElectronResolvedIsolatedHome(runtime, isolation)
    const page = await app.firstWindow()
    page.on('pageerror', (error) => pageErrors.push(error.message))
    await page.waitForLoadState('domcontentloaded')
    await page.setViewportSize({ width: 1440, height: 1100 })
    await openPipeline(page, repo)
    await expect(page.locator('[data-git-pipeline-node]')).toHaveCount(5)
    await mkdir('/tmp/tavro-git-pipeline-popover', { recursive: true })
    await page.screenshot({
      path: '/tmp/tavro-git-pipeline-popover/01-open.png',
      fullPage: false
    })
    await page.locator('[data-git-pipeline-close]').click()
    await expect(page.locator('[data-git-pipeline-popover]')).toHaveCount(0)
    await page.locator('[data-git-pipeline-trigger]').click()
    await expect(page.locator('[data-git-pipeline-popover]')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-git-pipeline-popover]')).toHaveCount(0)
    await page.screenshot({ path: '/tmp/tavro-git-pipeline-popover/02-closed.png' })
    expect(pageErrors).toEqual([])
  } finally {
    await closeElectronAppForE2E(app)
  }
})
