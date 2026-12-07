import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, freemem, release, tmpdir, totalmem } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { _electron, type ElectronApplication } from '@stablyai/playwright-test'
import {
  createElectronHomeIsolation,
  assertElectronResolvedIsolatedHome
} from '../../../../tests/e2e/desktop/electron-fixtures/electron-home-isolation'
import { closeElectronAppForE2E } from '../../../../tests/e2e/desktop/electron-fixtures/electron-process-shutdown'
import { getE2ECompletedOnboardingProfile } from '../../../../tests/e2e/desktop/electron-fixtures/e2e-completed-onboarding-profile'

type RunRecord = Record<string, unknown> & {
  passed: boolean
  samples: unknown[]
  errors: string[]
}

assert.equal(process.platform, 'darwin', 'This packaged App diagnostic targets macOS')
const appPath = resolve(process.argv[2]!)
const evidence = resolve(process.argv[3] ?? import.meta.dirname)
const iterations = Number(process.argv[4] ?? 3)
assert.ok(Number.isInteger(iterations) && iterations > 0 && iterations <= 5)
mkdirSync(evidence, { recursive: true })
const asarSha256 = createHash('sha256')
  .update(readFileSync(join(appPath, 'Contents/Resources/app.asar')))
  .digest('hex')
const runs: RunRecord[] = []
const report = {
  date: '2026-12-04',
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  osRelease: release(),
  cpu: cpus()[0]?.model,
  logicalCpus: cpus().length,
  totalMemoryBytes: totalmem(),
  freeMemoryAtStartBytes: freemem(),
  appPath,
  asarSha256,
  viewport: { width: 1440, height: 960 },
  runs,
  methodology:
    'Fresh disposable profile per launch; OS file caches not flushed. No real model, user profile or restored conversations. Hidden windows: idle foreground polling is not represented. Startup ends at nonempty body plus preload API; not full workspace ready. Electron getAppMetrics is sampled, excludes unreported external daemons/providers; workingSetSize is not unique physical memory. CDP heap is renderer-only. Not a leak or long-session test.'
}

for (let iteration = 0; iteration < iterations; iteration++) {
  const profile = mkdtempSync(join(tmpdir(), 'tavro-language-audit-'))
  const isolation = createElectronHomeIsolation({
    inheritedEnv: { PATH: process.env.PATH, TMPDIR: tmpdir(), LANG: 'zh_CN.UTF-8' },
    launchEnv: {},
    extraEnv: {},
    userDataDir: profile
  })
  const seed = getE2ECompletedOnboardingProfile()
  writeFileSync(
    join(profile, 'orca-data.json'),
    JSON.stringify({
      ...seed,
      settings: { ...seed.settings, theme: 'dark', uiLanguage: 'zh' }
    })
  )
  const run: RunRecord = { iteration: iteration + 1, passed: false, samples: [], errors: [] }
  let application: ElectronApplication | undefined
  const started = performance.now()
  try {
    application = await _electron.launch({
      executablePath: join(appPath, 'Contents/MacOS/Tavro'),
      args: [
        '--password-store=basic',
        '--use-mock-keychain',
        '-ApplePersistenceIgnoreState',
        'YES'
      ],
      env: {
        ...isolation.env,
        TAVRO_USER_DATA_PATH: profile,
        TAVRO_BACKGROUND_LAUNCH: '1',
        TAVRO_E2E_HEADLESS: '1',
        TAVRO_STARTUP_DIAGNOSTICS: '1',
        NODE_ENV: 'production'
      },
      timeout: 30_000
    })
    run.launchMs = performance.now() - started
    const identity = await application.evaluate(({ app }) => ({
      name: app.getName(),
      version: app.getVersion(),
      packaged: app.isPackaged,
      home: app.getPath('home'),
      profile: app.getPath('userData')
    }))
    assertElectronResolvedIsolatedHome(identity.home, isolation)
    assert.equal(resolve(identity.profile), resolve(profile))
    assert.equal(identity.packaged, true)
    run.identity = { name: identity.name, version: identity.version }
    const page = await application.firstWindow({ timeout: 30_000 })
    page.on('pageerror', (error) => run.errors.push(error.message))
    await page.setViewportSize(report.viewport)
    await page.waitForFunction(
      () => Boolean(window.api?.updater && document.body.innerText.trim()),
      undefined,
      { timeout: 25_000 }
    )
    run.bodyAndApiReadyMs = performance.now() - started
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
    const rendererObservation = await page.evaluateHandle(() => {
      const state: { durations: number[]; observer: PerformanceObserver | null } = {
        durations: [],
        observer: null
      }
      state.observer = new PerformanceObserver((list) => {
        state.durations.push(...list.getEntries().map((entry) => entry.duration))
      })
      state.observer.observe({ type: 'longtask', buffered: false })
      return state
    })
    for (let sample = 0; sample < 8; sample++) {
      await new Promise((resolve) => setTimeout(resolve, 1000))
      const main = await application.evaluate(async ({ app, BrowserWindow }) => ({
        appMetrics: app.getAppMetrics(),
        memory: process.memoryUsage(),
        physicalMemory: await process.getProcessMemoryInfo(),
        windows: BrowserWindow.getAllWindows().map((window) => ({
          visible: window.isVisible(),
          focused: window.isFocused()
        }))
      }))
      assert.ok(main.windows.every((window) => !window.visible && !window.focused))
      const renderer = await cdp.send('Performance.getMetrics')
      run.samples.push({ elapsedMs: performance.now() - started, ...main, renderer })
    }
    run.renderer = await rendererObservation.evaluate((state) => {
      state.observer?.disconnect()
      return {
        longTaskDurationsMs: state.durations,
        domNodes: document.querySelectorAll('*').length,
        visibility: document.visibilityState
      }
    })
    await rendererObservation.dispose()
    if (iteration === 0) {
      await page.screenshot({ path: join(evidence, 'isolated-startup.png') })
    }
    await cdp.detach()
    assert.deepEqual(run.errors, [])
    run.passed = true
  } catch (error) {
    run.failure = String(error)
    process.exitCode = 1
  } finally {
    if (application) {
      const child = application.process()
      await closeElectronAppForE2E(application, { cleanupDaemonsForUserDataDir: profile })
      run.processExited = child.exitCode !== null || child.signalCode !== null
    }
    rmSync(profile, { recursive: true, force: true })
    run.profileRemoved = !existsSync(profile)
    report.runs.push(run)
    writeFileSync(join(evidence, 'app-profile.json'), `${JSON.stringify(report, null, 2)}\n`)
    console.log(
      JSON.stringify({
        iteration: run.iteration,
        passed: run.passed,
        startupMs: run.bodyAndApiReadyMs,
        profileRemoved: run.profileRemoved,
        failure: run.failure
      })
    )
  }
  if (!run.passed) {
    break
  }
}
