import {
  appendFile,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { describe, expect, it, vi } from 'vitest'
import {
  TS_1,
  codexTokenLine,
  seedAllProviders,
  appendAllProviders
} from './usage-scan-worker-fixture'
import { readClaudeUsageSourceCache } from '../../claude-usage/persisted-source-cache'
import type { CodexUsagePersistedFile } from '../../codex-usage/types'
import type { MuseUsagePersistedFile } from '../../muse-usage/types'
import type { OpenCodeUsagePersistedDatabase } from '../../opencode-usage/types'
import { ANTIGRAVITY_CACHE_FILE_NAME } from '../../antigravity-usage/antigravity-usage-cache'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import { spawnWorkerThread } from '../../worker-threads/worker-thread-spawn'
import {
  readUsageSourceCache,
  usageSourceCachePath,
  type UsageSourceCacheRef
} from '../cache/usage-source-cache-file'
import type { UsageScanWorktreeRef } from '../provider-lifecycle/usage-provider-contract'
import { getUsageWorktreeFingerprint } from '../worktree-attribution/usage-worktree-refs'
import {
  scanClaudeUsageOnWorker,
  scanCodexUsageOnWorker,
  scanMuseUsageOnWorker,
  scanOpenCodeUsageOnWorker,
  UsageScanWorkerClient
} from './usage-scan-worker-client'

function fingerprintFor(worktrees: readonly UsageScanWorktreeRef[]): string {
  const byRepo = new Map<string, { worktreeId: string; path: string; displayName: string }[]>()
  for (const wt of worktrees) {
    const list = byRepo.get(wt.repoId) ?? []
    list.push({ worktreeId: wt.worktreeId, path: wt.path, displayName: wt.displayName })
    byRepo.set(wt.repoId, list)
  }
  return getUsageWorktreeFingerprint(byRepo)
}

async function bundleWorkerEntry(dir: string): Promise<string> {
  const entry = join(dir, 'usage-scan-worker.cjs')
  await build({
    entryPoints: [resolve('src/main/usage/scan-worker/usage-scan-worker-entry.ts')],
    outfile: entry,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    banner: {
      js: "if (process.env.TAVRO_USAGE_TEST_HOME && require('node:os').homedir() !== process.env.TAVRO_USAGE_TEST_HOME) throw new Error('Usage fixture worker escaped its synthetic home'); Date.now = () => Date.parse('2026-12-09T02:00:00.000Z')"
    },
    logLevel: 'silent'
  })
  return entry
}

describe('2.6 usage scan-worker end-to-end equivalence, incremental cache, and recovery', () => {
  it('preserves all five providers and persisted source state through warm, append, rename, corrupt-cache recovery, and deletion', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'tavro-usage-e2e-')))
    const fakeHome = join(dir, 'home')
    const wtAlpha = join(dir, 'repo-alpha')
    await mkdir(fakeHome, { recursive: true })
    await mkdir(wtAlpha, { recursive: true })
    const corpus = await seedAllProviders(fakeHome, wtAlpha)
    const { userData, xdgData, openCodeDb, antigravityDir } = corpus
    const entry = await bundleWorkerEntry(dir)
    const workerEnv: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: fakeHome,
      USERPROFILE: fakeHome,
      TAVRO_USAGE_TEST_HOME: fakeHome,
      XDG_DATA_HOME: xdgData,
      XDG_CONFIG_HOME: join(fakeHome, '.config'),
      TAVRO_USER_DATA_PATH: userData,
      OPENCODE_DB: openCodeDb,
      TAVRO_RUST_RUNTIME_PATH: resolveRustRuntimePath()
    }
    const createClient = () =>
      new UsageScanWorkerClient({
        workerFactory: () => spawnWorkerThread(entry, { name: 'tavro-usage-scan', env: workerEnv })
      })
    let client = createClient()
    const worktrees: UsageScanWorktreeRef[] = [
      { repoId: 'repo-1', worktreeId: 'wt-alpha', path: wtAlpha, displayName: 'alpha' }
    ]
    const cacheRef = (
      prefix: string,
      provider: string,
      schemaVersion: number,
      trees = worktrees
    ): UsageSourceCacheRef => ({
      path: join(userData, `${prefix}-${provider}-sources.json`),
      schemaVersion,
      worktreeFingerprint: fingerprintFor(trees)
    })
    type Reports = {
      claude: Awaited<ReturnType<typeof scanClaudeUsageOnWorker>>
      codex: Awaited<ReturnType<typeof scanCodexUsageOnWorker>>
      muse: Awaited<ReturnType<typeof scanMuseUsageOnWorker>>
      opencode: Awaited<ReturnType<typeof scanOpenCodeUsageOnWorker>>
      antigravity: Awaited<ReturnType<UsageScanWorkerClient['antigravity']>>
    }
    const scan = async (
      prefix: string,
      trees = worktrees,
      previous?: Reports,
      journalHome = userData
    ): Promise<Reports> => {
      const [claude, codex, muse, opencode, antigravity] = await Promise.all([
        scanClaudeUsageOnWorker(
          (body) => client.scan(body.providerId === 'claude' ? { ...body, profileDirs: [] } : body),
          trees,
          cacheRef(prefix, 'claude', 7, trees),
          previous?.claude
        ),
        scanCodexUsageOnWorker(
          (body) => client.scan(body),
          trees,
          cacheRef(prefix, 'codex', 8, trees),
          previous?.codex
        ),
        scanMuseUsageOnWorker(
          (body) => client.scan(body),
          trees,
          cacheRef(prefix, 'muse', 3, trees),
          previous?.muse
        ),
        scanOpenCodeUsageOnWorker(
          (body) => client.scan(body),
          trees,
          cacheRef(prefix, 'opencode', 5, trees),
          previous?.opencode
        ),
        client.antigravity(journalHome, [antigravityDir])
      ])
      return { claude, codex, muse, opencode, antigravity }
    }
    const sourceState = async (prefix: string, trees = worktrees, journalHome = userData) => ({
      claude: (await readClaudeUsageSourceCache(cacheRef(prefix, 'claude', 7, trees))).sources,
      codex: await readUsageSourceCache<CodexUsagePersistedFile>(
        cacheRef(prefix, 'codex', 8, trees)
      ),
      muse: await readUsageSourceCache<MuseUsagePersistedFile>(cacheRef(prefix, 'muse', 3, trees)),
      opencode: await readUsageSourceCache<OpenCodeUsagePersistedDatabase>(
        cacheRef(prefix, 'opencode', 5, trees)
      ),
      antigravity: JSON.parse(
        await readFile(join(journalHome, ANTIGRAVITY_CACHE_FILE_NAME), 'utf8')
      )
    })
    const freshUserData = join(dir, 'fresh-user-data')
    try {
      vi.stubEnv('HOME', fakeHome)
      vi.stubEnv('USERPROFILE', fakeHome)
      const cold = await scan('live')
      expect(cold.claude.sessions).toMatchObject([
        { sessionId: 'claude-e2e-1', primaryWorktreeId: 'wt-alpha', totalInputTokens: 100 }
      ])
      expect(cold.codex.sessions).toMatchObject([
        { sessionId: 'codex-e2e-1', primaryWorktreeId: 'wt-alpha', totalInputTokens: 200 }
      ])
      expect(cold.muse.sessions).toMatchObject([
        { primaryWorktreeId: 'wt-alpha', totalInputTokens: 80, totalOutputTokens: 20 }
      ])
      expect(cold.opencode.sessions).toMatchObject([
        { sessionId: 'oc-e2e-1', primaryWorktreeId: 'wt-alpha', totalInputTokens: 320 }
      ])
      expect(cold.antigravity.journalEntries).toMatchObject([{ totalTokens: 190 }])
      expect(cold.antigravity.externalEntries).toMatchObject([
        { inputTokens: 11, outputTokens: 3, totalTokens: 14, costUsd: null }
      ])
      const coldSources = await sourceState('live')
      for (const sources of [
        coldSources.claude,
        coldSources.codex,
        coldSources.muse,
        coldSources.opencode
      ]) {
        expect(sources).toHaveLength(1)
      }
      expect(coldSources.claude[0].parseResumeState).toMatchObject({
        parsedBytes: (await readFile(corpus.claudeFile)).byteLength,
        lineCount: 2,
        ownedTokenMaxima: [[100, 40, 10, 5, 0, 0]]
      })
      expect(coldSources.codex[0].parseResumeState).toMatchObject({
        parsedBytes: (await readFile(corpus.codexFile)).byteLength,
        previousTotals: { inputTokens: 200, outputTokens: 50, totalTokens: 250 }
      })
      expect(coldSources.muse[0].ownedEventKeys).toHaveLength(1)
      expect(coldSources.opencode[0].ownedSessionIds).toEqual(['oc-e2e-1'])

      const warm = await scan('live', worktrees, cold)
      expect(warm).toEqual(cold)
      expect(await sourceState('live')).toEqual(coldSources)

      await appendAllProviders(corpus, wtAlpha)
      const incremental = await scan('live', worktrees, warm)
      expect(incremental.claude.sessions).toMatchObject([{ totalInputTokens: 400 }])
      expect(incremental.codex.sessions).toMatchObject([
        { totalInputTokens: 500, totalOutputTokens: 120 }
      ])
      expect(incremental.muse.sessions).toMatchObject([
        { totalInputTokens: 200, totalOutputTokens: 50 }
      ])
      expect(incremental.opencode.sessions).toMatchObject([
        { totalInputTokens: 570, totalOutputTokens: 90 }
      ])
      expect(incremental.antigravity.journalEntries).toMatchObject([
        { totalTokens: 330 },
        { totalTokens: 250 }
      ])
      expect(
        incremental.antigravity.externalEntries
          .map((event) => {
            if (event.totalTokens === null) {
              throw new Error('Synthetic external usage must report its token total')
            }
            return event.totalTokens
          })
          .sort((a, b) => a - b)
      ).toEqual([14, 49])
      await mkdir(freshUserData)
      await copyFile(
        join(userData, 'agent-session-domain.db'),
        join(freshUserData, 'agent-session-domain.db')
      )
      expect(await scan('fresh', worktrees, undefined, freshUserData)).toEqual(incremental)
      const incrementalSources = await sourceState('live')
      expect(await sourceState('fresh', worktrees, freshUserData)).toEqual(incrementalSources)
      expect(incrementalSources.claude[0].parseResumeState).toMatchObject({
        parsedBytes: (await readFile(corpus.claudeFile)).byteLength,
        lineCount: 4,
        ownedTokenMaxima: [
          [150, 40, 10, 5, 0, 0],
          [250, 40, 10, 5, 0, 0]
        ]
      })
      expect(incrementalSources.codex[0].parseResumeState).toMatchObject({
        parsedBytes: (await readFile(corpus.codexFile)).byteLength,
        previousTotals: { inputTokens: 500, outputTokens: 120, totalTokens: 620 }
      })
      expect(incrementalSources.muse[0].ownedEventKeys).toHaveLength(2)

      const renamedTrees = worktrees.map((tree) => ({ ...tree, displayName: 'alpha-v2' }))
      const renamed = await scan('live', renamedTrees, incremental)
      for (const report of [renamed.claude, renamed.codex, renamed.muse, renamed.opencode]) {
        expect(report.dailyAggregates[0].projectLabel).toBe('alpha-v2')
      }
      expect(await scan('renamed-fresh', renamedTrees, undefined, freshUserData)).toEqual(renamed)
      expect(await sourceState('renamed-fresh', renamedTrees, freshUserData)).toEqual(
        await sourceState('live', renamedTrees)
      )

      for (const [provider, version] of [
        ['claude', 7],
        ['codex', 8],
        ['muse', 3],
        ['opencode', 5]
      ] as const) {
        await writeFile(
          cacheRef('live', provider, version, renamedTrees).path,
          '{corrupt-sidecar-json'
        )
      }
      await writeFile(join(userData, ANTIGRAVITY_CACHE_FILE_NAME), '{corrupt-antigravity-cache')
      await appendFile(corpus.codexFile, '{truncated malformed json line\n')
      await client.dispose()
      client = createClient()
      const recovered = await scan('live', renamedTrees)
      expect(recovered).toEqual(renamed)
      expect(await scan('recovered-fresh', renamedTrees, undefined, freshUserData)).toEqual(
        recovered
      )
      expect(await sourceState('recovered-fresh', renamedTrees, freshUserData)).toEqual(
        await sourceState('live', renamedTrees)
      )

      for (const source of [
        corpus.claudeFile,
        corpus.codexFile,
        corpus.museFile,
        corpus.openCodeDb,
        corpus.antigravityDb,
        join(userData, 'agent-session-domain.db')
      ]) {
        await rm(source)
      }
      const removed = await scan('live', renamedTrees, recovered)
      for (const report of [removed.claude, removed.codex, removed.muse, removed.opencode]) {
        expect(report.sessions).toEqual([])
        expect(report.dailyAggregates).toEqual([])
      }
      expect(removed.antigravity).toEqual({ journalEntries: [], externalEntries: [] })
      const removedSources = await sourceState('live', renamedTrees)
      expect(removedSources).toEqual({
        claude: [],
        codex: [],
        muse: [],
        opencode: [],
        antigravity: { version: 1, strings: [], databases: {} }
      })
    } finally {
      try {
        await client.dispose()
      } finally {
        vi.unstubAllEnvs()
        await rm(dir, { recursive: true, force: true })
      }
    }
  })

  it('migrates legacy inline cache via exclusive splitCacheFile, fails closed on missing Rust binary, and disposes cleanly', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'tavro-usage-worker-fault-')))
    const entry = await bundleWorkerEntry(dir)
    const legacyCacheFile = join(dir, 'tavro-codex-usage.json')
    await writeFile(
      legacyCacheFile,
      JSON.stringify({
        schemaVersion: 8,
        worktreeFingerprint: '[]',
        sessions: [{ sessionId: 'legacy-1' }],
        dailyAggregates: [],
        processedFiles: [{ path: '/tmp/rollout.jsonl', mtimeMs: 1, size: 10 }],
        scanState: { enabled: true }
      })
    )

    const client = new UsageScanWorkerClient({
      workerFactory: () =>
        spawnWorkerThread(entry, {
          name: 'tavro-usage-scan',
          env: { ...process.env, TAVRO_RUST_RUNTIME_PATH: resolveRustRuntimePath() }
        })
    })
    try {
      const split = await client.splitCacheFile({
        cacheFile: legacyCacheFile,
        sourceKey: 'processedFiles'
      })
      expect(split.migrated).toBe(true)
      expect(split.reportText).not.toBeNull()
      const report = JSON.parse(split.reportText!)
      expect(report).toEqual({
        schemaVersion: 8,
        worktreeFingerprint: '[]',
        sessions: [{ sessionId: 'legacy-1' }],
        dailyAggregates: [],
        scanState: { enabled: true }
      })
      expect(
        await readUsageSourceCache({
          path: usageSourceCachePath(legacyCacheFile),
          schemaVersion: 8,
          worktreeFingerprint: '[]'
        })
      ).toEqual([{ path: '/tmp/rollout.jsonl', mtimeMs: 1, size: 10 }])
    } finally {
      await client.dispose()
    }

    await expect(
      client.scan({
        operation: 'scan',
        providerId: 'codex',
        worktrees: [],
        sourceCache: { path: join(dir, 'unused.json'), schemaVersion: 8, worktreeFingerprint: '[]' }
      })
    ).rejects.toThrow('Usage scan scheduler disposed')

    // Missing Rust binary must fail closed rather than silently falling back.
    const fakeHome = join(dir, 'missing-bin-home')
    const codexDir = join(fakeHome, '.codex', 'sessions', '2026', '12', '09')
    await mkdir(codexDir, { recursive: true })
    await writeFile(join(codexDir, 'rollout-1.jsonl'), `${codexTokenLine(TS_1, 100, 10)}\n`)
    const sourceCache: UsageSourceCacheRef = {
      path: usageSourceCachePath(legacyCacheFile),
      schemaVersion: 8,
      worktreeFingerprint: '[]'
    }
    const cacheBeforeFailure = await readFile(sourceCache.path)
    const brokenClient = new UsageScanWorkerClient({
      workerFactory: () =>
        spawnWorkerThread(entry, {
          name: 'tavro-usage-scan',
          env: {
            ...process.env,
            HOME: fakeHome,
            USERPROFILE: fakeHome,
            TAVRO_USAGE_TEST_HOME: fakeHome,
            TAVRO_USER_DATA_PATH: join(fakeHome, 'user-data'),
            TAVRO_RUST_RUNTIME_PATH: join(dir, 'nonexistent-tavro-rust')
          }
        })
    })
    try {
      vi.stubEnv('HOME', fakeHome)
      vi.stubEnv('USERPROFILE', fakeHome)
      await expect(
        scanCodexUsageOnWorker((body) => brokenClient.scan(body), [], sourceCache)
      ).rejects.toThrow('nonexistent-tavro-rust')
      expect(await readFile(sourceCache.path)).toEqual(cacheBeforeFailure)
    } finally {
      try {
        await brokenClient.dispose()
      } finally {
        vi.unstubAllEnvs()
        await rm(dir, { recursive: true, force: true })
      }
    }
  })
})
