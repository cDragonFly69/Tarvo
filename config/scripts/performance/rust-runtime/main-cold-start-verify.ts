import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import Database from '../../../../src/main/sqlite/sync-database.ts'
import { projectAgentSessionDomainList } from '../../../../src/main/runtime/agent-session/records/agent-session-domain-list-projection-test-reference.ts'
import { AgentSessionDomainRustSession } from '../../../../src/main/rust-runtime/rust-agent-session-domain-client.ts'
import { invokeAgentSessionDomainList } from '../../../../src/main/rust-runtime/agent-session-domain-test-reference.ts'
import {
  clearPrimedDesktopStartupHandshakeForTests,
  primeDesktopStartupHandshake,
  type DesktopStartupHandshakeRequest
} from '../../../../src/main/rust-runtime/rust-desktop-startup-handshake-client.ts'
import {
  rustEvaluateMenuState,
  type MenuRuleInput
} from '../../../../src/main/menu/rust-menu-tray-client.ts'
import {
  rustRectHasVisibleAreaOnAnyDisplay,
  type DisplayWorkArea,
  type WindowRect
} from '../../../../src/main/window/presentation/rust-window-bounds-client.ts'
import { PluginMarketplaceService } from '../../../../src/main/plugins/catalog/plugin-marketplace-service.ts'
import { createPluginMarketplaceStartup } from '../../../../src/main/startup/plugin-startup/plugin-marketplace-startup.ts'
import { resetDeferredStartupRegistryForTests } from '../../../../src/main/startup/deferred-startup-task.ts'
import {
  notifyRendererStartupHydrated,
  resetRendererStartupHydratedForTests
} from '../../../../src/main/startup/renderer-startup-hydration.ts'

const SyncDatabaseCtor = (Database as unknown as { default?: typeof Database }).default ?? Database

const root = resolve(import.meta.dirname, '../../../..')
export const releaseBinaryPath = join(
  root,
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)
const binary = releaseBinaryPath

const menuInput: MenuRuleInput = {
  platform: 'darwin',
  appUpdatesEnabled: true,
  publisherServicesEnabled: true,
  hasQuitHandler: false,
  hasQuitAndStopAllSessions: true
}
const rect: WindowRect = { x: 120, y: 80, width: 1280, height: 800 }
const displays: DisplayWorkArea[] = [{ x: 0, y: 0, width: 1728, height: 1117 }]
const requests: DesktopStartupHandshakeRequest[] = [
  {
    id: 'startup-menu',
    command: 'menu-tray',
    payload: { op: 'evaluate_menu_state', input: menuInput }
  },
  {
    id: 'startup-window-bounds',
    command: 'window-bounds',
    payload: { op: 'has_visible_area', rect, minVisibleWidth: 440, minVisibleHeight: 280, displays }
  }
]

function wait(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms))
}

function waitFor(predicate: () => boolean, timeoutMs: number): Promise<number> {
  const startedAt = performance.now()
  return new Promise((resolvePromise, reject) => {
    const started = setTimeout(() => reject(new Error('waitFor timed out')), timeoutMs)
    const tick = (): void => {
      if (predicate()) {
        clearTimeout(started)
        resolvePromise(performance.now() - startedAt)
        return
      }
      setTimeout(tick, 10)
    }
    tick()
  })
}

function summarizeSamples(samples: number[]): {
  median: number
  p95: number
  min: number
  mean: number
} {
  const sorted = [...samples].sort((left, right) => left - right)
  const percentile = (fraction: number): number =>
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))] ?? 0
  return {
    median: percentile(0.5),
    p95: percentile(0.95),
    min: sorted[0] ?? 0,
    mean: samples.reduce((total, value) => total + value, 0) / Math.max(1, samples.length)
  }
}

export async function measurePersistentSession(dbPath: string): Promise<Record<string, unknown>> {
  const session = new AgentSessionDomainRustSession({ databasePath: dbPath })
  try {
    const firstStarted = performance.now()
    await session.request({ op: 'list', limit: 200 })
    const coldFirstCallMs = performance.now() - firstStarted
    await session.listPages({ limit: 500 })
    const timed = async (
      operation: () => Promise<unknown>,
      reps = 10
    ): Promise<{
      ms: { median: number; p95: number; min: number; mean: number }
    }> => {
      const samples: number[] = []
      for (let index = 0; index < reps; index += 1) {
        const started = performance.now()
        await operation()
        samples.push(performance.now() - started)
      }
      return { ms: summarizeSamples(samples) }
    }
    return {
      coldFirstCallMs: Number(coldFirstCallMs.toFixed(3)),
      listPage: await timed(() => session.request({ op: 'list', limit: 200 })),
      listAll: await timed(() => session.listPages({ limit: 500 }), 6),
      changes: await timed(() => session.nextChanges(200, 'chg:5000:0'))
    }
  } finally {
    await session.close()
  }
}

export function verifyParity(dbPath: string): { identical: boolean; pages: number; rows: number } {
  const db = new SyncDatabaseCtor(dbPath, { readonly: true })
  let tsCursor: string | null | undefined
  let pages = 0
  let rows = 0
  let identical = true
  try {
    for (let page = 0; page < 20; page += 1) {
      const request = {
        id: page + 1,
        op: 'list' as const,
        limit: 500,
        ...(tsCursor ? { cursor: tsCursor } : {})
      }
      const ts = projectAgentSessionDomainList(db, request)
      const rust = invokeAgentSessionDomainList(dbPath, request)
      if (!isDeepStrictEqual(ts, rust)) {
        identical = false
        break
      }
      if (!ts.ok) {
        identical = false
        break
      }
      pages += 1
      rows += ts.sessions.length
      if (!ts.hasMore) {
        break
      }
      tsCursor = ts.nextCursor
    }
    const changesRequest = { id: 99, op: 'changes' as const, limit: 200, cursor: 'chg:5000:0' }
    const tsChanges = projectAgentSessionDomainList(db, changesRequest)
    const rustChanges = invokeAgentSessionDomainList(dbPath, changesRequest)
    if (!isDeepStrictEqual(tsChanges, rustChanges)) {
      identical = false
    }
  } finally {
    db.close()
  }
  return { identical, pages, rows }
}

export async function verifySpawnCounts(workRoot: string): Promise<Record<string, unknown>> {
  const wrapper = join(workRoot, 'tavro-rust-wrapper.sh')
  const log = join(workRoot, 'spawn.log')
  writeFileSync(
    wrapper,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> "$TAVRO_BENCH_SPAWN_LOG"\nexec "$TAVRO_BENCH_REAL_BINARY" "$@"\n`
  )
  chmodSync(wrapper, 0o755)
  writeFileSync(log, '')
  const priorPath = process.env.TAVRO_RUST_RUNTIME_PATH
  process.env.TAVRO_RUST_RUNTIME_PATH = wrapper
  process.env.TAVRO_BENCH_SPAWN_LOG = log
  process.env.TAVRO_BENCH_REAL_BINARY = binary
  const count = (): number =>
    readFileSync(log, 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0).length
  try {
    clearPrimedDesktopStartupHandshakeForTests()
    const beforeBatch = count()
    await primeDesktopStartupHandshake(requests)
    rustEvaluateMenuState(menuInput)
    rustRectHasVisibleAreaOnAnyDisplay(rect, 440, 280, displays)
    const batchSpawns = count() - beforeBatch
    const batchLines = readFileSync(log, 'utf8').trim().split('\n')
    const batchCommands = batchLines.filter((line) => line.trim().length > 0)

    clearPrimedDesktopStartupHandshakeForTests()
    const beforeSeparate = count()
    rustEvaluateMenuState(menuInput)
    rustRectHasVisibleAreaOnAnyDisplay(rect, 440, 280, displays)
    const separateSpawns = count() - beforeSeparate
    const separateCommands = readFileSync(log, 'utf8').trim().split('\n').slice(batchSpawns)
    return { batchSpawns, separateSpawns, batchCommands, separateCommands }
  } finally {
    clearPrimedDesktopStartupHandshakeForTests()
    if (priorPath === undefined) {
      delete process.env.TAVRO_RUST_RUNTIME_PATH
    } else {
      process.env.TAVRO_RUST_RUNTIME_PATH = priorPath
    }
    delete process.env.TAVRO_BENCH_SPAWN_LOG
    delete process.env.TAVRO_BENCH_REAL_BINARY
  }
}

export async function verifyPluginDeferral(workRoot: string): Promise<Record<string, unknown>> {
  const shimDir = join(workRoot, 'bin')
  const pluginsDir = join(workRoot, 'plugins')
  mkdirSync(shimDir, { recursive: true })
  mkdirSync(pluginsDir, { recursive: true })
  const gitLog = join(workRoot, 'git-spawn.log')
  const gitShim = join(shimDir, 'git')
  writeFileSync(
    gitShim,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> "$TAVRO_BENCH_GIT_LOG"\nif [ "$1" = "--version" ]; then echo "git version 2.0.0"; exit 0; fi\nexit 1\n`
  )
  chmodSync(gitShim, 0o755)
  writeFileSync(gitLog, '')
  const priorPath = process.env.PATH ?? ''
  const priorLog = process.env.TAVRO_BENCH_GIT_LOG
  process.env.PATH = `${shimDir}:${priorPath}`
  process.env.TAVRO_BENCH_GIT_LOG = gitLog
  const gitAttempts = (): string[] =>
    readFileSync(gitLog, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
  const cloneAttempts = (): number =>
    gitAttempts().filter((line) => line.includes(' clone ')).length
  const warnings = console.warn
  console.warn = () => {}
  try {
    resetRendererStartupHydratedForTests()
    resetDeferredStartupRegistryForTests()
    const service = new PluginMarketplaceService({ pluginsDataDir: pluginsDir })
    const controller = createPluginMarketplaceStartup({
      getService: () => service,
      isEnabled: () => true,
      isOnline: () => true
    })
    controller.defer(60_000)
    await wait(30)
    const beforeHydration = cloneAttempts()
    notifyRendererStartupHydrated()
    const hydrationLatencyMs = await waitFor(() => cloneAttempts() >= 2, 8_000)
    await wait(60)
    const afterHydration = cloneAttempts()
    controller.dispose()

    resetRendererStartupHydratedForTests()
    resetDeferredStartupRegistryForTests()
    writeFileSync(gitLog, '')
    const onDemandPlugins = join(workRoot, 'plugins-ondemand')
    mkdirSync(onDemandPlugins, { recursive: true })
    const onDemandService = new PluginMarketplaceService({ pluginsDataDir: onDemandPlugins })
    const onDemandController = createPluginMarketplaceStartup({
      getService: () => onDemandService,
      isEnabled: () => true,
      isOnline: () => true
    })
    onDemandController.defer(60_000)
    onDemandController.requestOnDemand()
    const onDemandLatencyMs = await waitFor(() => cloneAttempts() >= 2, 8_000)
    await wait(60)
    const onDemandAttempts = cloneAttempts()
    notifyRendererStartupHydrated()
    await wait(60)
    const afterLateHydration = cloneAttempts()
    onDemandController.dispose()
    return {
      gitAttemptsBeforeHydration: beforeHydration,
      gitAttemptsAfterHydration: afterHydration,
      hydrationTriggerLatencyMs: Number(hydrationLatencyMs.toFixed(2)),
      onDemandGitAttempts: onDemandAttempts,
      onDemandTriggerLatencyMs: Number(onDemandLatencyMs.toFixed(2)),
      afterLateHydrationGitAttempts: afterLateHydration,
      deferredTimerCancelledOnDemand: afterLateHydration === onDemandAttempts,
      gitAttemptsSample: gitAttempts().slice(-2)
    }
  } finally {
    console.warn = warnings
    process.env.PATH = priorPath
    if (priorLog === undefined) {
      delete process.env.TAVRO_BENCH_GIT_LOG
    } else {
      process.env.TAVRO_BENCH_GIT_LOG = priorLog
    }
    resetDeferredStartupRegistryForTests()
    resetRendererStartupHydratedForTests()
  }
}
