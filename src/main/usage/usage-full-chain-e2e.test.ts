import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { describe, expect, it, vi } from 'vitest'
import { runProcessSync } from '@tavro/process-host'
import type { createUsageService } from '../backend/usage-service'
import type { createTestUsageStoreHost } from './usage-store-host-test-fixture'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'
import { appendAllProviders, seedAllProviders } from './scan-worker/usage-scan-worker-fixture'
import type { ClaudeUsageSnapshot } from '../../shared/agent-usage/analytics/claude-usage-types'
import type { CodexUsageSnapshot } from '../../shared/agent-usage/analytics/codex-usage-types'
import type { OpenCodeUsageSnapshot } from '../../shared/agent-usage/analytics/opencode-usage-types'
import type { MuseUsageSnapshot } from '../../shared/agent-usage/analytics/muse-usage-types'
import type { AntigravityUsageSnapshot } from '../../shared/agent-usage/analytics/antigravity-usage-types'

const FIXED_NOW_MS = Date.parse('2026-12-09T02:00:00.000Z')
const PROVIDERS = [
  'claudeUsage',
  'codexUsage',
  'openCodeUsage',
  'museUsage',
  'antigravityUsage'
] as const

type BundledFullChainModule = {
  createUsageService: typeof createUsageService
  createTestUsageStoreHost: typeof createTestUsageStoreHost
  buildUsageOverview: (
    input: unknown,
    t?: (key: string) => string
  ) => {
    dataProviderCount: number
    hasAnyData: boolean
    hasPartialCost: boolean
    daily: unknown[]
    providers: { id: string; estimatedCostUsd: number | null }[]
  }
  buildUsageModelRows: (input: unknown, filter: string, metric: string) => unknown[]
  mergeHourlyUsage: (input: unknown, selected: readonly string[]) => unknown[]
  usageViewData: (
    overview: unknown,
    models: unknown[],
    days: unknown[],
    hourly: unknown[]
  ) => {
    totalTokens: number
    costKnown: boolean
    providers: { provider: string; costKnown: boolean }[]
  }
}

function listDescendantProcesses(rootPid: number): { pid: number; comm: string }[] {
  const res = runProcessSync({
    program: '/bin/ps',
    args: ['-ax', '-o', 'pid=,ppid=,comm='],
    maxOutputBytes: 4 * 1024 * 1024
  })
  if (res.code !== 0) {
    return []
  }
  const byParent = new Map<number, { pid: number; comm: string }[]>()
  for (const line of res.stdout.split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)
    if (!match) {
      continue
    }
    const pid = Number(match[1])
    const ppid = Number(match[2])
    const comm = match[3].trim()
    const list = byParent.get(ppid) ?? []
    list.push({ pid, comm })
    byParent.set(ppid, list)
  }
  const descendants: { pid: number; comm: string }[] = []
  const queue = [...(byParent.get(rootPid) ?? [])]
  while (queue.length > 0) {
    const item = queue.shift()!
    if (item.comm === 'ps' || item.comm.endsWith('/ps')) {
      continue
    }
    descendants.push(item)
    const next = byParent.get(item.pid)
    if (next) {
      queue.push(...next)
    }
  }
  return descendants
}

async function bundleFullChainHarness(bundleDir: string): Promise<string> {
  await mkdir(bundleDir, { recursive: true })
  const workerOut = join(bundleDir, 'usage-scan-worker-entry.js')
  const serviceEntry = join(bundleDir, 'service-entry.ts')
  const serviceBundle = join(bundleDir, 'service.cjs')
  await writeFile(
    serviceEntry,
    `export { createUsageService } from ${JSON.stringify(resolve('src/main/backend/usage-service.ts'))}
export { createTestUsageStoreHost } from ${JSON.stringify(resolve('src/main/usage/usage-store-host-test-fixture.ts'))}
export { buildUsageOverview } from ${JSON.stringify(resolve('src/renderer/src/components/stats/usage-overview-model.ts'))}
export { buildUsageModelRows } from ${JSON.stringify(resolve('src/renderer/src/components/stats/usage-model-rows.ts'))}
export { mergeHourlyUsage } from ${JSON.stringify(resolve('src/renderer/src/components/stats/t3-code/usage-hourly-data.ts'))}
export { usageViewData } from ${JSON.stringify(resolve('src/renderer/src/components/stats/t3-code/usage-view-data.ts'))}
`
  )
  await Promise.all([
    build({
      entryPoints: [resolve('src/main/usage/scan-worker/usage-scan-worker-entry.ts')],
      outfile: workerOut,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      external: ['electron', 'better-sqlite3', 'bun:sqlite'],
      banner: { js: `Date.now = () => ${FIXED_NOW_MS};` },
      logLevel: 'silent'
    }),
    build({
      entryPoints: [serviceEntry],
      outfile: serviceBundle,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      external: ['electron', 'better-sqlite3', 'bun:sqlite'],
      plugins: [
        {
          name: 'renderer-i18n-stub',
          setup(builder) {
            builder.onResolve({ filter: /^@\/i18n\/i18n$/ }, () => ({
              path: 'i18n-stub',
              namespace: 'test-stub'
            }))
            builder.onLoad({ filter: /.*/, namespace: 'test-stub' }, () => ({
              contents: 'export const translate = (key) => key',
              loader: 'js'
            }))
            builder.onResolve({ filter: /^@\// }, (arg) => ({
              path: resolve('src/renderer/src', arg.path.slice(2))
            }))
          }
        }
      ],
      logLevel: 'silent'
    })
  ])
  return serviceBundle
}

describe('2.6 usage full-chain E2E (scan -> IPC service -> UI view model -> clean shutdown)', () => {
  it('projects all five providers through UsageService into UI view model with unknown-cost fidelity, incremental parity, and zero orphans', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'tavro-usage-full-e2e-')))
    const fakeHome = join(dir, 'home')
    const wtAlpha = join(dir, 'repo-alpha')
    await mkdir(fakeHome, { recursive: true })
    await mkdir(wtAlpha, { recursive: true })
    const corpus = await seedAllProviders(fakeHome, wtAlpha)
    const serviceBundle = await bundleFullChainHarness(join(dir, 'bundle'))

    const origNow = Date.now
    try {
      Date.now = () => FIXED_NOW_MS
      vi.stubEnv('HOME', fakeHome)
      vi.stubEnv('USERPROFILE', fakeHome)
      vi.stubEnv('XDG_DATA_HOME', corpus.xdgData)
      vi.stubEnv('XDG_CONFIG_HOME', join(fakeHome, '.config'))
      vi.stubEnv('TAVRO_USER_DATA_PATH', corpus.userData)
      vi.stubEnv('OPENCODE_DB', corpus.openCodeDb)
      vi.stubEnv('ANTIGRAVITY_DATA_DIR', join(fakeHome, '.gemini', 'antigravity'))
      vi.stubEnv('TAVRO_RUST_RUNTIME_PATH', resolveRustRuntimePath())

      const defaultAgConvDir = join(fakeHome, '.gemini', 'antigravity', 'conversations')
      await mkdir(defaultAgConvDir, { recursive: true })
      await writeFile(join(defaultAgConvDir, 'session-1.db'), await readFile(corpus.antigravityDb))

      const mod = (await import(serviceBundle)) as BundledFullChainModule
      const host = mod.createTestUsageStoreHost({
        userDataPath: corpus.userData,
        catalog: {
          repoIds: ['repo-1'],
          worktreesByRepo: [
            ['repo-1', [{ worktreeId: 'wt-alpha', path: wtAlpha, displayName: 'alpha' }]]
          ]
        }
      })
      const service = mod.createUsageService(host)

      const collectViewModel = async () => {
        const [claudeSnap, codexSnap, openCodeSnap, museSnap, agSnap] = (await Promise.all(
          PROVIDERS.map((prefix) =>
            service.invoke(`${prefix}:getSnapshot`, { scope: 'all', range: '30d' }, false)
          )
        )) as [
          ClaudeUsageSnapshot,
          CodexUsageSnapshot,
          OpenCodeUsageSnapshot,
          MuseUsageSnapshot,
          AntigravityUsageSnapshot
        ]
        const overview = mod.buildUsageOverview(
          {
            claude: {
              scanState: claudeSnap.scanState,
              summary: claudeSnap.summary,
              daily: claudeSnap.daily
            },
            codex: {
              scanState: codexSnap.scanState,
              summary: codexSnap.summary,
              daily: codexSnap.daily
            },
            opencode: {
              scanState: openCodeSnap.scanState,
              summary: openCodeSnap.summary,
              daily: openCodeSnap.daily
            },
            muse: {
              scanState: museSnap.scanState,
              summary: museSnap.summary,
              daily: museSnap.daily
            },
            antigravity: {
              scanState: agSnap.scanState,
              summary: agSnap.summary,
              daily: agSnap.daily
            }
          },
          (key) => key
        )
        const models = mod.buildUsageModelRows(
          {
            claude: claudeSnap.modelBreakdown,
            codex: codexSnap.modelBreakdown,
            antigravity: agSnap.modelBreakdown,
            opencode: openCodeSnap.modelBreakdown,
            muse: museSnap.modelBreakdown
          },
          'all',
          'tokens'
        )
        const hourly = mod.mergeHourlyUsage(
          {
            claude: claudeSnap.hourly,
            codex: codexSnap.hourly,
            antigravity: agSnap.hourly,
            opencode: openCodeSnap.hourly,
            muse: museSnap.hourly
          },
          ['claude', 'codex', 'opencode', 'muse', 'antigravity']
        )
        return {
          overview,
          models,
          viewData: mod.usageViewData(overview, models, overview.daily, hourly)
        }
      }

      try {
        await service.ready
        await Promise.all(
          PROVIDERS.map((prefix) =>
            service.invoke(`${prefix}:setEnabled`, { enabled: true }, false)
          )
        )
        await Promise.all(
          PROVIDERS.map((prefix) => service.invoke(`${prefix}:refresh`, { force: true }, false))
        )

        const cold = await collectViewModel()
        expect(cold.overview.dataProviderCount).toBe(5)
        expect(cold.overview.hasAnyData).toBe(true)
        expect(cold.overview.hasPartialCost).toBe(true)
        expect(cold.overview.providers.find((p) => p.id === 'muse')?.estimatedCostUsd).toBeNull()
        expect(cold.viewData.providers.find((p) => p.provider === 'muse')?.costKnown).toBe(false)
        expect(cold.viewData.totalTokens).toBeGreaterThan(0)
        expect(cold.models.length).toBeGreaterThanOrEqual(4)

        await Promise.all(
          PROVIDERS.map((prefix) => service.invoke(`${prefix}:refresh`, { force: true }, false))
        )
        const warm = await collectViewModel()
        expect(warm.viewData).toEqual(cold.viewData)

        await appendAllProviders(corpus, wtAlpha)
        await writeFile(
          join(defaultAgConvDir, 'session-1.db'),
          await readFile(corpus.antigravityDb)
        )
        await Promise.all(
          PROVIDERS.map((prefix) => service.invoke(`${prefix}:refresh`, { force: true }, false))
        )
        const incremental = await collectViewModel()
        expect(incremental.viewData.totalTokens).toBeGreaterThan(cold.viewData.totalTokens)
      } finally {
        await service.stop()
      }

      const remainingRustChildren = listDescendantProcesses(process.pid).filter((proc) =>
        proc.comm.includes('tavro-rust')
      )
      expect(remainingRustChildren).toEqual([])
    } finally {
      Date.now = origNow
      vi.unstubAllEnvs()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('fails closed across all five Rust-backed providers when tavro-rust binary is missing', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'tavro-usage-failclosed-')))
    const fakeHome = join(dir, 'home')
    const wtAlpha = join(dir, 'repo-alpha')
    await mkdir(fakeHome, { recursive: true })
    await mkdir(wtAlpha, { recursive: true })
    const corpus = await seedAllProviders(fakeHome, wtAlpha)
    const serviceBundle = await bundleFullChainHarness(join(dir, 'bundle'))
    const missingBinary = join(dir, 'missing-tavro-rust-binary')

    try {
      vi.stubEnv('HOME', fakeHome)
      vi.stubEnv('USERPROFILE', fakeHome)
      vi.stubEnv('XDG_DATA_HOME', corpus.xdgData)
      vi.stubEnv('XDG_CONFIG_HOME', join(fakeHome, '.config'))
      vi.stubEnv('TAVRO_USER_DATA_PATH', corpus.userData)
      vi.stubEnv('OPENCODE_DB', corpus.openCodeDb)
      vi.stubEnv('TAVRO_RUST_RUNTIME_PATH', missingBinary)

      const mod = (await import(serviceBundle)) as BundledFullChainModule
      const service = mod.createUsageService(
        mod.createTestUsageStoreHost({
          userDataPath: corpus.userData,
          catalog: {
            repoIds: ['repo-1'],
            worktreesByRepo: [
              ['repo-1', [{ worktreeId: 'wt-alpha', path: wtAlpha, displayName: 'alpha' }]]
            ]
          }
        })
      )
      try {
        await service.ready
        await Promise.all(
          PROVIDERS.map((prefix) =>
            service.invoke(`${prefix}:setEnabled`, { enabled: true }, false)
          )
        )
        const results = await Promise.allSettled(
          PROVIDERS.map((prefix) => service.invoke(`${prefix}:refresh`, { force: true }, false))
        )
        const states = (await Promise.all(
          PROVIDERS.map((prefix) => service.invoke(`${prefix}:getScanState`, undefined, false))
        )) as { lastScanError: string | null }[]

        for (const [index, prefix] of PROVIDERS.entries()) {
          const outcome = results[index]
          const state = states[index]
          const failedExplicitly =
            outcome.status === 'rejected' ||
            (typeof state.lastScanError === 'string' && state.lastScanError.length > 0)
          expect(failedExplicitly, `${prefix} must fail closed when tavro-rust is missing`).toBe(
            true
          )
        }
      } finally {
        await service.stop()
      }
    } finally {
      vi.unstubAllEnvs()
      await rm(dir, { recursive: true, force: true })
    }
  })
})
