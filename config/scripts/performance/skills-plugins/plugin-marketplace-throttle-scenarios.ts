import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { PluginMarketplaceService } from '../../../../src/main/plugins/catalog/plugin-marketplace-service.ts'
import { PluginMarketplaceStore } from '../../../../src/main/plugins/catalog/plugin-marketplace-store.ts'
import { abortPluginGitForShutdown } from '../../../../src/main/plugins/installation/plugin-git-repository.ts'
import { resetDeferredStartupRegistryForTests } from '../../../../src/main/startup/deferred-startup-task.ts'
import { createPluginMarketplaceStartup } from '../../../../src/main/startup/plugin-startup/plugin-marketplace-startup.ts'
import {
  BENCH_COMMUNITY_URL,
  BENCH_EXTRA_URLS,
  BENCH_OFFICIAL_URL,
  startProcessSampler
} from './plugin-marketplace-throttle-fixture.ts'

export type Mode = 'before' | 'after'
export type Sampler = Awaited<ReturnType<typeof startProcessSampler>>
const TTL_MS = 6 * 60 * 60 * 1000
const sleep = (ms: number): Promise<void> =>
  new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs: number
): Promise<void> {
  const deadline = performance.now() + timeoutMs
  while (performance.now() < deadline) {
    if (await predicate()) {
      return
    }
    await sleep(20)
  }
  throw new Error(`timed out after ${timeoutMs}ms`)
}

function gitCommandOf(line: string): string {
  const tokens = line.split(/\s+/)
  let index = 0
  while (tokens[index] === '-c') {
    index += 2
  }
  return tokens[index] ?? ''
}

function gitLogSummary(gitLogPath: string): {
  gitInvocations: number
  cloneInvocations: number
  fetchInvocations: number
  fetchTriggers: number
} {
  const lines = readFileSync(gitLogPath, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  const clones = lines.filter((line) => gitCommandOf(line) === 'clone').length
  const fetches = lines.filter((line) => gitCommandOf(line) === 'fetch').length
  return {
    gitInvocations: lines.length,
    cloneInvocations: clones,
    fetchInvocations: fetches,
    fetchTriggers: clones + fetches
  }
}

async function registerSources(dataDir: string, urls: readonly string[]): Promise<void> {
  const store = new PluginMarketplaceStore(dataDir)
  for (const url of urls) {
    await store.addSource({ kind: 'git', url, ref: 'main' })
  }
}

async function warmSnapshots(dataDir: string, urls: readonly string[]): Promise<void> {
  await registerSources(dataDir, urls)
  const service = new PluginMarketplaceService({ pluginsDataDir: dataDir })
  await service.refreshAll()
}

async function expireSnapshots(dataDir: string): Promise<void> {
  const store = new PluginMarketplaceStore(dataDir)
  for (const source of await store.listSources()) {
    const snapshot = await store.readSnapshot(source.id)
    if (!snapshot) {
      continue
    }
    await store.writeSnapshot({
      source,
      marketplaceCommit: snapshot.marketplaceCommit,
      marketplace: snapshot.marketplace,
      fetchedAt: Date.now() - TTL_MS - 60_000
    })
  }
}

async function measureScenario(
  name: string,
  gitLogPath: string,
  run: () => Promise<Record<string, unknown> | void>,
  settle?: () => Promise<void>
): Promise<Record<string, unknown>> {
  writeFileSync(gitLogPath, '')
  const sampler = await startProcessSampler()
  const started = performance.now()
  const details = (await run()) ?? {}
  if (settle) {
    await settle()
  }
  const elapsedMs = performance.now() - started
  const peak = await sampler.stop()
  return {
    name,
    elapsedMs: Number(elapsedMs.toFixed(2)),
    ...gitLogSummary(gitLogPath),
    ...peak,
    ...details
  }
}

function freshService(dataDir: string): PluginMarketplaceService {
  return new PluginMarketplaceService({ pluginsDataDir: dataDir })
}

function autoRefreshOptions(mode: Mode): { force?: boolean } {
  return mode === 'after' ? { force: false } : {}
}

async function runStartupScenario(
  workRoot: string,
  gitLogPath: string,
  name: string,
  warm: boolean
): Promise<Record<string, unknown>> {
  const dataDir = join(workRoot, `data-${name}`)
  mkdirSync(dataDir, { recursive: true })
  if (warm) {
    await warmSnapshots(dataDir, [BENCH_OFFICIAL_URL, BENCH_COMMUNITY_URL])
  }
  return measureScenario(
    name,
    gitLogPath,
    async () => {
      resetDeferredStartupRegistryForTests()
      const service = freshService(dataDir)
      const controller = createPluginMarketplaceStartup({
        getService: () => service,
        isEnabled: () => true,
        isOnline: () => true
      })
      controller.defer(60_000)
      controller.requestOnDemand()
      await waitFor(async () => {
        const states = await service.listSources()
        return states.length >= 2 && states.every((state) => state.marketplace !== null)
      }, 20_000)
      controller.dispose()
    },
    () => sleep(150)
  )
}

async function runPreparedRefresh(
  workRoot: string,
  gitLogPath: string,
  mode: Mode,
  name: string,
  sourceCount: number,
  options: { expire?: boolean; duplicate?: boolean } = {}
): Promise<Record<string, unknown>> {
  const dataDir = join(workRoot, `data-${name}`)
  mkdirSync(dataDir, { recursive: true })
  const urls = [BENCH_OFFICIAL_URL, BENCH_COMMUNITY_URL, ...BENCH_EXTRA_URLS].slice(0, sourceCount)
  await warmSnapshots(dataDir, urls)
  if (options.expire) {
    await expireSnapshots(dataDir)
  }
  const service = freshService(dataDir)
  const refresh = (): Promise<unknown> =>
    service.refreshAll(options.duplicate ? {} : autoRefreshOptions(mode))
  return measureScenario(name, gitLogPath, async () => {
    if (options.duplicate) {
      await Promise.all([refresh(), refresh(), refresh()])
      return
    }
    await refresh()
  })
}

async function runOnDemandRefresh(
  workRoot: string,
  gitLogPath: string
): Promise<Record<string, unknown>> {
  const dataDir = join(workRoot, 'data-on-demand-refresh')
  mkdirSync(dataDir, { recursive: true })
  await warmSnapshots(dataDir, [BENCH_OFFICIAL_URL, BENCH_COMMUNITY_URL])
  const service = freshService(dataDir)
  const before = await service.listSources()
  const target = before.find((state) => state.source.url === BENCH_OFFICIAL_URL)
  if (!target || !target.marketplace) {
    throw new Error('expected a warmed official marketplace')
  }
  return measureScenario('on-demand-refresh-within-ttl', gitLogPath, async () => {
    const refreshed = await service.refreshSource(target.id)
    return {
      fetchedAtAdvanced: (refreshed.marketplace?.fetchedAt ?? 0) > target.marketplace.fetchedAt
    }
  })
}

async function runDisposeCancellation(
  workRoot: string,
  gitLogPath: string,
  mode: Mode,
  samplerFor: (rootPid?: number) => Promise<Sampler>
): Promise<Record<string, unknown>> {
  const dataDir = join(workRoot, 'data-cancel-dispose')
  mkdirSync(dataDir, { recursive: true })
  const urls = [BENCH_OFFICIAL_URL, BENCH_COMMUNITY_URL, BENCH_EXTRA_URLS[0]!]
  await registerSources(dataDir, urls)
  const service = freshService(dataDir)
  writeFileSync(gitLogPath, '')
  const sampler = await samplerFor()
  const started = performance.now()
  const refresh = service.refreshAll()
  refresh.catch(() => undefined)
  await waitFor(() => readFileSync(gitLogPath, 'utf8').includes(' clone '), 5_000)
  await waitFor(async () => (await sampler.currentGitCount()) > 0, 5_000)
  const activeGitBeforeCancel = await sampler.currentGitCount()
  if (mode === 'after') {
    await service.dispose()
  } else {
    abortPluginGitForShutdown()
  }
  const outcomes = await Promise.allSettled([refresh])
  let remainingGitProcesses = 0
  const deadline = performance.now() + 3_000
  while (performance.now() < deadline) {
    remainingGitProcesses = await sampler.currentGitCount()
    if (remainingGitProcesses === 0) {
      break
    }
    await sleep(50)
  }
  const elapsedMs = performance.now() - started
  const peak = await sampler.stop()
  const summary = gitLogSummary(gitLogPath)
  return {
    name: 'dispose-cancellation',
    elapsedMs: Number(elapsedMs.toFixed(2)),
    ...summary,
    ...peak,
    registeredSources: urls.length,
    activeGitBeforeCancel,
    queuedTasksSkipped: summary.fetchTriggers < urls.length,
    remainingGitProcesses,
    jobsSettled: outcomes[0]?.status ?? 'pending'
  }
}

export async function runScenarios(args: {
  mode: Mode
  workRoot: string
  gitLogPath: string
  startSampler: (rootPid?: number) => Promise<Sampler>
}): Promise<Record<string, unknown>> {
  const { mode, workRoot, gitLogPath } = args
  const scenarios: Record<string, unknown> = {}
  scenarios['startup-first-launch'] = await runStartupScenario(
    workRoot,
    gitLogPath,
    'startup-first-launch',
    false
  )
  scenarios['startup-ttl-hit'] = await runStartupScenario(
    workRoot,
    gitLogPath,
    'startup-ttl-hit',
    true
  )
  scenarios['automatic-refresh-fresh-cache'] = await runPreparedRefresh(
    workRoot,
    gitLogPath,
    mode,
    'automatic-refresh-fresh-cache',
    2
  )
  scenarios['automatic-refresh-expired-cache'] = await runPreparedRefresh(
    workRoot,
    gitLogPath,
    mode,
    'automatic-refresh-expired-cache',
    2,
    { expire: true }
  )
  scenarios['manual-refresh-dedupe'] = await runPreparedRefresh(
    workRoot,
    gitLogPath,
    mode,
    'manual-refresh-dedupe',
    2,
    { duplicate: true }
  )
  scenarios['on-demand-refresh-within-ttl'] = await runOnDemandRefresh(workRoot, gitLogPath)
  // Runs last: before-mode shutdown abort is process-wide and permanent.
  scenarios['dispose-cancellation'] = await runDisposeCancellation(
    workRoot,
    gitLogPath,
    mode,
    args.startSampler
  )
  return scenarios
}
