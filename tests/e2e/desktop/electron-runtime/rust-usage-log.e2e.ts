import { _electron as electron, expect, test, type Page } from '@stablyai/playwright-test'
import { createHash } from 'node:crypto'
import {
  access,
  appendFile,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  assertElectronResolvedIsolatedHome,
  createElectronHomeIsolation
} from '../electron-fixtures/electron-home-isolation'
import { getTavroElectronLaunchArgs } from '../electron-fixtures/electron-launch-args'
import { closeElectronAppForE2E } from '../electron-fixtures/electron-process-shutdown'
import { getE2ECompletedOnboardingProfile } from '../electron-fixtures/e2e-completed-onboarding-profile'

const SESSION = 'rust-e2e-codex-session'
const MODEL = 'gpt-5-codex'
const OVERVIEW = '[data-usage-overview-trigger]'

function encodedLines(...entries: object[]): string {
  return `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`
}

function turn(
  cwd: string,
  id: string,
  timestamp: string,
  input: number,
  cached: number,
  output: number
): string {
  return encodedLines(
    { type: 'turn_context', payload: { turn_id: id, cwd, model: MODEL } },
    {
      type: 'event_msg',
      timestamp,
      payload: {
        type: 'token_count',
        info: {
          total_token_usage: {
            input_tokens: input,
            cached_input_tokens: cached,
            output_tokens: output,
            reasoning_output_tokens: 0,
            total_tokens: input + output
          }
        }
      }
    }
  )
}

async function openUsageLog(page: Page): Promise<void> {
  await page.locator(OVERVIEW).filter({ visible: true }).first().click()
  const modal = page.getByRole('dialog', { name: 'Usage', exact: true })
  const wideLog = modal.getByRole('radio', { name: 'Usage log', exact: true })
  const metric = modal.getByRole('combobox', { name: 'Usage metric' })
  await expect(wideLog.or(metric)).toBeVisible()
  if (await wideLog.isVisible()) {
    await wideLog.click()
  } else {
    await metric.click()
    await page.getByRole('option', { name: 'Usage log', exact: true }).click()
  }
}

// oxlint-disable-next-line no-empty-pattern -- Playwright callbacks require fixture destructuring.
test('Codex log renders real Rust scan, retains rows on runtime failure and recovers', async ({}, testInfo) => {
  // Never mutate the real Rust binary or seed the user's history: app, worker and child
  // share a disposable profile, plus a private copy of the prebuilt Rust binary.
  const mainPath = resolve('out/main/index.js')
  const binaryName = process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
  const nativeBuild = resolve(
    'native/tavro-rust/.build',
    `${process.platform}-${process.arch}`,
    binaryName
  )
  const profile = await realpath(await mkdtemp(join(tmpdir(), 'tavro-e2e-usage-')))
  const runtimeCopy = join(profile, binaryName)
  const disabledRuntime = join(profile, `unavailable-${binaryName}`)
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined

  try {
    await expect(
      access(mainPath),
      'Build Electron before running the Rust usage E2E'
    ).resolves.toBeUndefined()
    await expect(
      copyFile(nativeBuild, runtimeCopy),
      'Build the Rust runtime before running the Rust usage E2E'
    ).resolves.toBeUndefined()
    const nativeSha256 = createHash('sha256')
      .update(await readFile(runtimeCopy))
      .digest('hex')
    const settings = getE2ECompletedOnboardingProfile()
    await writeFile(
      join(profile, 'orca-data.json'),
      JSON.stringify({
        ...settings,
        settings: {
          ...settings.settings,
          automaticUpdates: false,
          telemetry: { ...settings.settings.telemetry, optedIn: false }
        }
      })
    )
    const isolation = createElectronHomeIsolation({
      userDataDir: profile,
      // Do not inherit provider credentials, history overrides, backend selectors or proxies.
      inheritedEnv: {
        PATH: process.env.PATH,
        Path: process.env.Path,
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        ComSpec: process.env.ComSpec
      },
      launchEnv: {},
      extraEnv: {
        NODE_ENV: 'development',
        TAVRO_BACKGROUND_LAUNCH: '1',
        TAVRO_E2E_HEADLESS: '1',
        TAVRO_TELEMETRY_DISABLED: '1',
        TAVRO_RUST_RUNTIME_PATH: runtimeCopy
      }
    })
    const home = isolation.isolatedHome
    const sessions = join(home, '.codex', 'sessions')
    const worktree = join(home, 'synthetic-worktree')
    await mkdir(sessions, { recursive: true })
    await mkdir(worktree)
    const rollout = join(sessions, 'rollout-rust-e2e.jsonl')
    const now = Date.now()
    const first = new Date(now - 120_000).toISOString()
    const second = new Date(now - 60_000).toISOString()
    await writeFile(
      rollout,
      encodedLines({ type: 'session_meta', payload: { id: SESSION, cwd: worktree } }) +
        turn(worktree, 'turn-1', first, 100, 8, 19)
    )

    app = await electron.launch({
      args: ['--disable-background-networking', ...getTavroElectronLaunchArgs(mainPath, false)],
      env: {
        ...isolation.env,
        APPDATA: join(home, 'AppData', 'Roaming'),
        LOCALAPPDATA: join(home, 'AppData', 'Local'),
        XDG_CONFIG_HOME: join(home, '.config'),
        XDG_DATA_HOME: join(home, '.local', 'share')
      }
    })
    const runtime = await app.evaluate(({ app }) => ({
      home: app.getPath('home'),
      profile: app.getPath('userData'),
      engine: {
        electron: process.versions.electron,
        node: process.versions.node,
        chromium: process.versions.chrome
      }
    }))
    assertElectronResolvedIsolatedHome(runtime.home, isolation)
    expect(runtime.profile).toBe(profile)
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const enabled = await page.evaluate(() => window.api.codexUsage.setEnabled({ enabled: true }))
    expect(enabled).toMatchObject({ enabled: true, hasAnyCodexData: false })

    await openUsageLog(page)
    const panel = page.getByRole('region', { name: 'Usage log', exact: true })
    const rows = panel
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name: SESSION, exact: true }) })
    const refresh = panel.getByRole('button', { name: 'Refresh usage', exact: true })
    const alert = panel.getByRole('alert')

    await expect(rows).toHaveCount(1)
    await expect(rows.first().getByRole('cell', { name: '119', exact: true })).toBeVisible()
    await expect(alert).toHaveCount(0)

    const sidecar = join(profile, 'tavro-codex-usage-sources.json')
    const coldSidecar = await readFile(sidecar)
    expect(coldSidecar.toString()).toContain(SESSION)

    await rename(runtimeCopy, disabledRuntime)
    try {
      // A changed rollout forces real parsing, not a warm-cache hit. Force the backend
      // scan via the real preload because log polling coalesces scans within 15 seconds.
      await appendFile(rollout, turn(worktree, 'turn-2', second, 151, 13, 36))
      const failed = await page.evaluate(() => window.api.codexUsage.refresh({ force: true }))
      expect(failed.lastScanError).toMatch(/ENOENT/)
      expect(failed.lastScanError).toContain(binaryName)
      expect(await readFile(sidecar)).toEqual(coldSidecar)

      await refresh.click()
      await expect(alert).toContainText('Codex')
      await expect(rows).toHaveCount(1)
      await expect(rows.first().getByRole('cell', { name: '119', exact: true })).toBeVisible()
    } finally {
      await rename(disabledRuntime, runtimeCopy)
    }

    const recovered = await page.evaluate(() => window.api.codexUsage.refresh({ force: true }))
    expect(recovered.lastScanError).toBeNull()
    expect(await readFile(sidecar)).not.toEqual(coldSidecar)
    await refresh.click()
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0).getByRole('cell', { name: '68', exact: true })).toBeVisible()
    await expect(rows.nth(1).getByRole('cell', { name: '119', exact: true })).toBeVisible()
    await expect(alert).toHaveCount(0)

    const response = await page.evaluate(() =>
      window.api.codexUsage.getUsageLog({ scope: 'all', limit: 200 })
    )
    expect(response).toMatchObject([
      {
        provider: 'codex',
        sessionId: SESSION,
        timestamp: second,
        model: MODEL,
        inputTokens: 46,
        outputTokens: 17,
        cachedInputTokens: 5,
        totalTokens: 68
      },
      {
        provider: 'codex',
        sessionId: SESSION,
        timestamp: first,
        model: MODEL,
        inputTokens: 92,
        outputTokens: 19,
        cachedInputTokens: 8,
        totalTokens: 119
      }
    ])
    const owned = await page.evaluate(() =>
      window.api.codexUsage.getUsageLog({ scope: 'tavro', limit: 200 })
    )
    expect(owned).toEqual([])
    await testInfo.attach('rust-usage-desktop', {
      contentType: 'application/json',
      body: JSON.stringify({
        provider: 'Codex',
        engine: runtime.engine,
        nativeSha256,
        cold: [119],
        withoutRuntime: { error: 'ENOENT', visibleTotals: [119], unchangedSidecar: true },
        recovered: [68, 119],
        tavroOnlyAfterRecoveryCount: owned.length,
        boundary: 'synthetic local Codex rollout → Rust → scan worker → Electron IPC → usage log'
      })
    })
  } finally {
    try {
      if (app) {
        await closeElectronAppForE2E(app, { cleanupDaemonsForUserDataDir: profile })
      }
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  }
})
