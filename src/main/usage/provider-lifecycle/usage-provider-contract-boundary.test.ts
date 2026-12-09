import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { describe, expect, it } from 'vitest'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import {
  readUsageSourceCache,
  writeUsageSourceCache,
  type UsageSourceCacheRef
} from '../cache/usage-source-cache-file'
import { createTestUsageStoreHost } from '../usage-store-host-test-fixture'
import { createUsageWorktreeResolver } from '../worktree-attribution/usage-worktree-resolver'
import {
  isHostOnlyUsageProviderId,
  isPluginUsageProviderId,
  type UsageProvider,
  type UsageProviderId,
  type UsageScanWorktreeRef
} from './usage-provider-contract'
import type { UsageProviderStoreState } from './usage-provider-store-contract'
import { UsageProviderStoreLifecycle } from './usage-provider-store-lifecycle'

type HostBoundarySession = {
  sessionId: string
  providerId: UsageProviderId
  model: string | null
  inputTokens: number | null
  outputTokens: number | null
  cachedInputTokens: number | null
  costUsd: number | null
  hasUnpricedUsage: boolean
  primaryWorktreeId: string | null
  locationBreakdown: {
    locationKey: string
    worktreeId: string | null
    repoId: string | null
    label: string
  }[]
}

type HostBoundaryDaily = {
  day: string
  projectKey: string
  worktreeId: string | null
  inputTokens: number | null
  outputTokens: number | null
  costUsd: number | null
  hasUnpricedUsage: boolean
}

type HostBoundarySource = {
  path: string
  mtimeMs: number
  size: number
  sessions: HostBoundarySession[]
  dailyAggregates: HostBoundaryDaily[]
}

type HostBoundaryStoreState = UsageProviderStoreState<'processedSources'> & {
  sessions: HostBoundarySession[]
  dailyAggregates: HostBoundaryDaily[]
  processedSources: HostBoundarySource[]
}

class HostBoundaryUsageStore extends UsageProviderStoreLifecycle<
  'processedSources',
  HostBoundaryStoreState,
  'hasData'
> {
  constructor(
    host: ReturnType<typeof createTestUsageStoreHost>,
    cacheFile: string,
    provider: UsageProvider<HostBoundarySession, HostBoundaryDaily>
  ) {
    super(host, {
      logTag: `[${provider.id}]`,
      resolveCacheFile: () => cacheFile,
      createDefaultState: () => ({
        schemaVersion: provider.schemaVersion,
        worktreeFingerprint: null,
        sessions: [],
        dailyAggregates: [],
        processedSources: [],
        scanState: {
          enabled: true,
          lastScanStartedAt: null,
          lastScanCompletedAt: null,
          lastScanError: null
        }
      }),
      normalizeState: (state) => state,
      sourceKey: 'processedSources',
      dataPresenceKey: 'hasData',
      scan: async (worktrees, sourceCache) => {
        const result = await provider.scan(worktrees, sourceCache)
        return {
          sessions: [...result.sessions],
          dailyAggregates: [...result.dailyAggregates]
        }
      },
      splitCacheFile: async () => ({ reportText: null, migrated: false })
    })
  }

  readState(): HostBoundaryStoreState {
    return this.state
  }
}

describe('2.5d Devin and dynamic plugin provider contract boundary', () => {
  it('classifies host-only provider IDs and rejects bare plugin prefix', () => {
    expect(isPluginUsageProviderId('plugin:acme-usage')).toBe(true)
    expect(isPluginUsageProviderId('plugin:')).toBe(false)
    expect(isPluginUsageProviderId('devin')).toBe(false)

    expect(isHostOnlyUsageProviderId('devin')).toBe(true)
    expect(isHostOnlyUsageProviderId('plugin:acme-usage')).toBe(true)
    expect(isHostOnlyUsageProviderId('claude')).toBe(false)
    expect(isHostOnlyUsageProviderId('codex')).toBe(false)
    expect(isHostOnlyUsageProviderId('opencode')).toBe(false)
    expect(isHostOnlyUsageProviderId('muse')).toBe(false)
  })

  it('preserves Devin missing-field and unknown-cost semantics with shared worktree attribution and sidecar cache', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'tavro-devin-contract-')))
    const wtAlpha = join(dir, 'repo-alpha')
    await mkdir(join(wtAlpha, 'packages', 'app'), { recursive: true })
    const cacheFile = join(dir, 'tavro-devin-usage.json')
    let worktrees: UsageScanWorktreeRef[] = [
      { repoId: 'repo-1', worktreeId: 'wt-alpha', path: wtAlpha, displayName: 'alpha' }
    ]
    const host = createTestUsageStoreHost({ userDataPath: dir })
    host.readCatalog = async () => ({
      repoIds: ['repo-1'],
      worktreesByRepo: [
        [
          'repo-1',
          worktrees.map((w) => ({
            worktreeId: w.worktreeId,
            path: w.path,
            displayName: w.displayName
          }))
        ]
      ]
    })
    let seenSourceCaches: { ref: UsageSourceCacheRef; cachedCount: number; rereadCount: number }[] =
      []
    const devinProvider: UsageProvider<HostBoundarySession, HostBoundaryDaily> = {
      id: 'devin',
      label: 'Devin',
      schemaVersion: 1,
      async scan(scanWorktrees, sourceCache) {
        const cached = await readUsageSourceCache<HostBoundarySource>(sourceCache)
        seenSourceCaches.push({
          ref: sourceCache,
          cachedCount: cached.length,
          rereadCount: cached.filter((item) => item.mtimeMs === -1).length
        })
        const resolveWorktree = await createUsageWorktreeResolver(scanWorktrees)
        const attributed = resolveWorktree(join(wtAlpha, 'packages', 'app'))
        const outside = resolveWorktree(join(dir, 'external-project'))
        expect(outside).toBeNull()
        const session: HostBoundarySession = {
          sessionId: 'devin-sess-1',
          providerId: 'devin',
          model: null,
          inputTokens: 1200,
          outputTokens: null,
          cachedInputTokens: 300,
          costUsd: null,
          hasUnpricedUsage: true,
          primaryWorktreeId: attributed?.worktreeId ?? null,
          locationBreakdown: [
            {
              locationKey: attributed ? `worktree:${attributed.worktreeId}` : 'unscoped',
              worktreeId: attributed?.worktreeId ?? null,
              repoId: attributed?.repoId ?? null,
              label: attributed?.displayName ?? 'Unscoped'
            }
          ]
        }
        const daily: HostBoundaryDaily = {
          day: '2026-12-09',
          projectKey: attributed ? `worktree:${attributed.worktreeId}` : 'unscoped',
          worktreeId: attributed?.worktreeId ?? null,
          inputTokens: 1200,
          outputTokens: null,
          costUsd: null,
          hasUnpricedUsage: true
        }
        await writeUsageSourceCache(sourceCache, [
          {
            path: join(dir, 'sessions', 'devin-sess-1.json'),
            mtimeMs: 1_700_000_000_000,
            size: 512,
            sessions: [session],
            dailyAggregates: [daily]
          }
        ])
        return { sessions: [session], dailyAggregates: [daily] }
      }
    }

    const store = new HostBoundaryUsageStore(host, cacheFile, devinProvider)
    try {
      const state1 = await store.refresh(true)
      expect(state1.hasData).toBe(true)
      expect(state1.lastScanError).toBeNull()
      expect(store.readState().sessions[0]).toMatchObject({
        providerId: 'devin',
        model: null,
        inputTokens: 1200,
        outputTokens: null,
        cachedInputTokens: 300,
        costUsd: null,
        hasUnpricedUsage: true,
        primaryWorktreeId: 'wt-alpha'
      })
      await store.flush()

      // Reload from persisted report preserves null/unpriced fields without coercing to 0.
      const persisted = JSON.parse(await readFile(cacheFile, 'utf8'))
      expect(persisted.sessions[0].outputTokens).toBeNull()
      expect(persisted.sessions[0].costUsd).toBeNull()
      expect(persisted.sessions[0].hasUnpricedUsage).toBe(true)
      expect(persisted).not.toHaveProperty('processedSources')

      // Usage log without explicit usageLogProvider fails closed rather than applying Codex/Claude math.
      await expect(store.getUsageLog('all', 50)).rejects.toThrow(
        'This provider does not support usage logs.'
      )

      // Worktree rename invalidates only affected sidecar source (marks mtimeMs = -1).
      worktrees = [
        { repoId: 'repo-1', worktreeId: 'wt-alpha', path: wtAlpha, displayName: 'alpha-renamed' }
      ]
      await store.refresh(true)
      expect(seenSourceCaches).toHaveLength(2)
      expect(seenSourceCaches[0].cachedCount).toBe(0)
      expect(seenSourceCaches[1].cachedCount).toBe(1)
      expect(seenSourceCaches[1].rereadCount).toBe(1)
    } finally {
      await store.settleScansForShutdown()
      await store.flush()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('propagates dynamic plugin scan errors without losing prior valid state and honors cancellation', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tavro-plugin-contract-'))
    const cacheFile = join(dir, 'tavro-plugin-acme-usage.json')
    const abortController = new AbortController()
    const host = createTestUsageStoreHost({
      userDataPath: dir,
      signal: abortController.signal
    })
    let mode: 'ok' | 'fail' = 'ok'
    const pluginProvider: UsageProvider<HostBoundarySession, HostBoundaryDaily> = {
      id: 'plugin:acme-usage',
      label: 'Acme Plugin',
      schemaVersion: 2,
      async scan() {
        if (mode === 'fail') {
          throw new Error('plugin upstream quota endpoint unavailable')
        }
        return {
          sessions: [
            {
              sessionId: 'acme-1',
              providerId: 'plugin:acme-usage',
              model: 'acme-v1',
              inputTokens: 400,
              outputTokens: 100,
              cachedInputTokens: null,
              costUsd: null,
              hasUnpricedUsage: true,
              primaryWorktreeId: null,
              locationBreakdown: []
            }
          ],
          dailyAggregates: []
        }
      }
    }

    const store = new HostBoundaryUsageStore(host, cacheFile, pluginProvider)
    try {
      const okState = await store.refresh(true)
      expect(okState.hasData).toBe(true)
      expect(okState.lastScanError).toBeNull()

      mode = 'fail'
      const errState = await store.refresh(true)
      expect(errState.lastScanError).toBe('plugin upstream quota endpoint unavailable')
      expect(errState.hasData).toBe(true)
      expect(store.readState().sessions[0].sessionId).toBe('acme-1')

      mode = 'ok'
      const recovered = await store.refresh(true)
      expect(recovered.lastScanError).toBeNull()

      abortController.abort()
      await expect(store.refresh(true)).rejects.toThrow()
      expect(store.getScanState().lastScanError).toBeNull()
    } finally {
      await store.settleScansForShutdown()
      await store.flush()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('rejects devin and dynamic plugin provider IDs at the Rust CLI boundary without stdout', () => {
    const runtime = resolveRustRuntimePath()
    for (const rejectedProvider of ['devin', 'plugin:acme-usage']) {
      const result = runProcessSync({
        program: runtime,
        args: ['usage', '--input', '-', '--provider', rejectedProvider, '--now-ms', '0']
      })
      expect(result.code).not.toBe(0)
      expect(result.stdout).toBe('')
      expect(result.stderr).toContain(rejectedProvider)
    }
  })
})
