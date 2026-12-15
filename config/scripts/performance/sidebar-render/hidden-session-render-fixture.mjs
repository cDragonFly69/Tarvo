// Isolated Electron fixture, launch arguments, and profile helpers for the hidden-session A/B benchmark.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const WORKTREE_COUNT = 5
export const SESSIONS_PER_WORKTREE = 10
const ONBOARDING_FINAL_STEP = 3
const ONBOARDING_FLOW_VERSION = 2

export function makeCompletedOnboardingProfile() {
  return {
    settings: {
      telemetry: {
        optedIn: true,
        installId: '00000000-0000-4000-8000-000000000000',
        existedBeforeTelemetryRelease: false
      }
    },
    onboarding: {
      flowVersion: ONBOARDING_FLOW_VERSION,
      closedAt: 1,
      outcome: 'completed',
      lastCompletedStep: ONBOARDING_FINAL_STEP
    },
    ui: {
      contextualToursSeenIds: [
        'workspace-board',
        'browser',
        'tasks',
        'automations',
        'workspace-creation'
      ],
      contextualToursAutoEligible: false,
      projectOrderManualDefaultNoticeDismissed: true
    }
  }
}

export function createFixtureRepo() {
  const repoDir = mkdtempSync(path.join(os.tmpdir(), 'tavro-perf2-hidden-render-repo-'))
  const cleanupDirs = [repoDir]
  execFileSync('git', ['init'], { cwd: repoDir, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.email', 'perf2@test.local'], {
    cwd: repoDir,
    stdio: 'ignore'
  })
  execFileSync('git', ['config', 'user.name', 'Perf2 Benchmark'], { cwd: repoDir, stdio: 'ignore' })
  writeFileSync(path.join(repoDir, 'README.md'), '# Tavro hidden session render fixture\n')
  writeFileSync(
    path.join(repoDir, 'package.json'),
    `${JSON.stringify({ private: true }, null, 2)}\n`
  )
  mkdirSync(path.join(repoDir, 'src'), { recursive: true })
  writeFileSync(path.join(repoDir, 'src', 'index.ts'), 'export const perf2Fixture = true\n')
  execFileSync('git', ['add', '-A'], { cwd: repoDir, stdio: 'ignore' })
  execFileSync('git', ['commit', '-m', 'Initial hidden session render fixture'], {
    cwd: repoDir,
    stdio: 'ignore'
  })
  for (let index = 2; index <= WORKTREE_COUNT; index += 1) {
    const worktreeDir = path.join(
      path.dirname(repoDir),
      `tavro-perf2-hidden-render-worktree-${index}-${Date.now()}`
    )
    cleanupDirs.push(worktreeDir)
    execFileSync('git', ['worktree', 'add', worktreeDir, '-b', `perf2-worktree-${index}`], {
      cwd: repoDir,
      stdio: 'ignore'
    })
  }
  return { repoDir, cleanupDirs }
}

export function launchArgs(mainPath, headful) {
  // Launch through package.json so app.getAppPath() matches the repository root and resources resolve.
  const appPath = path.dirname(path.dirname(path.dirname(mainPath)))
  const keychainArgs =
    process.platform === 'darwin' ? ['--password-store=basic', '--use-mock-keychain'] : []
  if (process.platform === 'darwin') {
    return [...keychainArgs, appPath, '-ApplePersistenceIgnoreState', 'YES']
  }
  if (headful || process.platform !== 'linux') {
    return [...keychainArgs, appPath]
  }
  return [
    '--no-sandbox',
    '--disable-gpu',
    '--disable-gpu-compositing',
    '--disable-gpu-sandbox',
    '--disable-dev-shm-usage',
    '--in-process-gpu',
    ...keychainArgs,
    appPath
  ]
}

export function launchEnv(cleanEnv, userDataDir, isolatedHome, headful) {
  return {
    ...cleanEnv,
    NODE_ENV: 'development',
    TAVRO_BACKGROUND_LAUNCH: '1',
    TAVRO_E2E_USER_DATA_DIR: userDataDir,
    HOME: isolatedHome,
    USERPROFILE: isolatedHome,
    TAVRO_E2E_HOME_DIR: isolatedHome,
    ...(headful ? { TAVRO_E2E_HEADFUL: '1' } : { TAVRO_E2E_HEADLESS: '1' })
  }
}

export function gitHead(root) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

export function currentGitStatus(root) {
  try {
    return execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}
