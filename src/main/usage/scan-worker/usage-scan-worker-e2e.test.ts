import { appendFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'
import Database from '../../sqlite/sync-database'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import { spawnWorkerThread } from '../../worker-threads/worker-thread-spawn'
import { writeOpenCodeUsageDatabase } from '../../opencode-usage/opencode-usage-sqlite-fixture'
import { usageSourceCachePath, type UsageSourceCacheRef } from '../cache/usage-source-cache-file'
import type { UsageScanWorktreeRef } from '../provider-lifecycle/usage-provider-contract'
import { getUsageWorktreeFingerprint } from '../worktree-attribution/usage-worktree-refs'
import {
  scanClaudeUsageOnWorker,
  scanCodexUsageOnWorker,
  scanMuseUsageOnWorker,
  scanOpenCodeUsageOnWorker,
  UsageScanWorkerClient
} from './usage-scan-worker-client'

const TS_1 = '2026-12-09T01:00:00.000Z'
const TS_2 = '2026-12-09T01:05:00.000Z'
const TS_1_MICROS = Date.parse(TS_1) * 1000

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical)
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)])
    )
  }
  return value
}

function fingerprintFor(worktrees: readonly UsageScanWorktreeRef[]): string {
  const byRepo = new Map<string, { worktreeId: string; path: string; displayName: string }[]>()
  for (const wt of worktrees) {
    const list = byRepo.get(wt.repoId) ?? []
    list.push({ worktreeId: wt.worktreeId, path: wt.path, displayName: wt.displayName })
    byRepo.set(wt.repoId, list)
  }
  return getUsageWorktreeFingerprint(byRepo)
}

function claudeTurnLine(id: string, cwd: string, timestamp: string, inputTokens: number): string {
  return JSON.stringify({
    type: 'assistant',
    sessionId: 'claude-e2e-1',
    cwd,
    timestamp,
    message: {
      id,
      model: 'claude-sonnet-4-6',
      usage: {
        input_tokens: inputTokens,
        output_tokens: 40,
        cache_read_input_tokens: 10,
        cache_creation_input_tokens: 5
      }
    }
  })
}

function codexTokenLine(timestamp: string, totalInput: number, totalOutput: number): string {
  return JSON.stringify({
    type: 'event_msg',
    timestamp,
    payload: {
      type: 'token_count',
      info: {
        total_token_usage: {
          input_tokens: totalInput,
          cached_input_tokens: 0,
          output_tokens: totalOutput,
          reasoning_output_tokens: 0,
          total_tokens: totalInput + totalOutput
        }
      }
    }
  })
}

async function bundleWorkerEntry(dir: string): Promise<string> {
  const entry = join(dir, 'usage-scan-worker.cjs')
  await build({
    entryPoints: [resolve('src/main/usage/scan-worker/usage-scan-worker-entry.ts')],
    outfile: entry,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent'
  })
  return entry
}

async function seedAllProviders(fakeHome: string, wtAlpha: string) {
  const userData = join(fakeHome, 'tavro-user-data')
  const xdgData = join(fakeHome, '.local', 'share')

  // 1. Claude transcript
  const claudeDir = join(fakeHome, '.claude', 'projects', 'alpha')
  await mkdir(claudeDir, { recursive: true })
  const claudeFile = join(claudeDir, 'claude-e2e-1.jsonl')
  await writeFile(claudeFile, `${claudeTurnLine('msg-1', wtAlpha, TS_1, 100)}\n`)

  // 2. Codex rollout
  const codexDir = join(fakeHome, '.codex', 'sessions', '2026', '12', '09')
  await mkdir(codexDir, { recursive: true })
  const codexFile = join(codexDir, 'rollout-e2e-1.jsonl')
  await writeFile(
    codexFile,
    `${[
      JSON.stringify({ type: 'session_meta', payload: { id: 'codex-e2e-1', cwd: wtAlpha } }),
      JSON.stringify({
        type: 'turn_context',
        payload: { turn_id: 'turn-1', cwd: wtAlpha, model: 'gpt-5-codex' }
      }),
      codexTokenLine(TS_1, 200, 50)
    ].join('\n')}\n`
  )

  // 3. Muse session log
  const museDir = join(xdgData, 'muse', 'sessions', '2026', '12', '09', 'muse-e2e-1')
  await mkdir(museDir, { recursive: true })
  const museFile = join(museDir, 'session.jsonl')
  await writeFile(
    museFile,
    `${[
      JSON.stringify({
        payload_type: 'runtime.session.metadata',
        payload: { record: { workspace_root: wtAlpha, model_id: 'muse-1' } }
      }),
      JSON.stringify({
        payload_type: 'runtime.session',
        recorded_at: TS_1_MICROS,
        payload: {
          event: { kind: 'model_completed', usage: { input_tokens: 80, output_tokens: 20 } }
        }
      })
    ].join('\n')}\n`
  )

  // 4. OpenCode SQLite database
  const openCodeDb = join(xdgData, 'opencode', 'opencode.db')
  writeOpenCodeUsageDatabase(openCodeDb, {
    generation: 'v2-only',
    worktree: wtAlpha,
    v2Sessions: [
      {
        id: 'oc-e2e-1',
        directory: wtAlpha,
        title: 'OC E2E',
        model: 'gpt-5',
        cost: 0.01,
        tokensInput: 300,
        tokensOutput: 60,
        tokensCacheRead: 20,
        tokensCacheWrite: 0,
        timeCreated: Date.parse(TS_1),
        timeUpdated: Date.parse(TS_1)
      }
    ]
  })

  // 5. Antigravity journal database
  await mkdir(userData, { recursive: true })
  const agDb = new Database(join(userData, 'agent-session-domain.db'))
  try {
    agDb.exec(`
      CREATE TABLE agent_session_records(session_id TEXT, record_json TEXT);
      CREATE TABLE journal_chat_state(session_id TEXT, epoch TEXT, last_sequence INTEGER);
      CREATE TABLE journal_items(session_id TEXT, item_id TEXT, revision INTEGER, kind TEXT, root INTEGER, payload_json TEXT);
    `)
    agDb
      .prepare('INSERT INTO agent_session_records VALUES (?, ?)')
      .run('ag-e2e-1', JSON.stringify({ provider: 'antigravity' }))
    agDb.prepare('INSERT INTO journal_chat_state VALUES (?, ?, ?)').run('ag-e2e-1', 'ep-1', 1)
    agDb.prepare('INSERT INTO journal_items VALUES (?, ?, ?, ?, ?, ?)').run(
      'ag-e2e-1',
      'turn-1',
      1,
      'turn',
      1,
      JSON.stringify({
        body: {
          kind: 'turn',
          state: 'completed',
          completedAt: Date.parse(TS_1),
          tokenUsage: {
            scope: 'turn',
            tokens: {
              inputTokens: 150,
              cacheReadInputTokens: 10,
              cacheCreationInputTokens: 0,
              outputTokens: 30
            }
          }
        }
      })
    )
  } finally {
    agDb.close()
  }

  return { userData, xdgData, claudeFile, codexFile, museFile, openCodeDb }
}

describe('2.6 usage scan-worker end-to-end equivalence, incremental cache, and recovery', () => {
  it('runs all five providers concurrently, matches cold vs incremental/warm scans, re-attributes on worktree rename, and isolates corrupt cache/input', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'tavro-usage-e2e-')))
    const fakeHome = join(dir, 'home')
    const wtAlpha = join(dir, 'repo-alpha')
    await mkdir(fakeHome, { recursive: true })
    await mkdir(wtAlpha, { recursive: true })

    const { userData, xdgData, claudeFile, codexFile, openCodeDb } = await seedAllProviders(
      fakeHome,
      wtAlpha
    )
    const entry = await bundleWorkerEntry(dir)
    const workerEnv: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: fakeHome,
      XDG_DATA_HOME: xdgData,
      XDG_CONFIG_HOME: join(fakeHome, '.config'),
      TAVRO_USER_DATA_PATH: userData,
      OPENCODE_DB: openCodeDb,
      TAVRO_RUST_RUNTIME_PATH: resolveRustRuntimePath()
    }
    const prevHome = process.env.HOME
    process.env.HOME = fakeHome
    const client = new UsageScanWorkerClient({
      workerFactory: () => spawnWorkerThread(entry, { name: 'tavro-usage-scan', env: workerEnv })
    })

    const worktrees: UsageScanWorktreeRef[] = [
      { repoId: 'repo-1', worktreeId: 'wt-alpha', path: wtAlpha, displayName: 'alpha' }
    ]
    const fp1 = fingerprintFor(worktrees)
    const cacheRef = (name: string, schemaVersion: number, fp: string): UsageSourceCacheRef => ({
      path: join(userData, `${name}-sources.json`),
      schemaVersion,
      worktreeFingerprint: fp
    })

    try {
      // 1. Concurrent cold scan across all 5 providers on one shared worker.
      const [claude1, codex1, muse1, openCode1, ag1] = await Promise.all([
        scanClaudeUsageOnWorker(
          (body) => client.scan(body.providerId === 'claude' ? { ...body, profileDirs: [] } : body),
          worktrees,
          cacheRef('claude', 7, fp1)
        ),
        scanCodexUsageOnWorker((body) => client.scan(body), worktrees, cacheRef('codex', 8, fp1)),
        scanMuseUsageOnWorker((body) => client.scan(body), worktrees, cacheRef('muse', 3, fp1)),
        scanOpenCodeUsageOnWorker(
          (body) => client.scan(body),
          worktrees,
          cacheRef('opencode', 5, fp1)
        ),
        client.antigravity(userData, [])
      ])

      expect(claude1.sessions).toHaveLength(1)
      expect(claude1.sessions[0].primaryWorktreeId).toBe('wt-alpha')
      expect(claude1.sessions[0].totalInputTokens).toBe(100)

      expect(codex1.sessions).toHaveLength(1)
      expect(codex1.sessions[0].primaryWorktreeId).toBe('wt-alpha')
      expect(codex1.sessions[0].totalInputTokens).toBe(200)

      expect(muse1.sessions).toHaveLength(1)
      expect(muse1.sessions[0].primaryWorktreeId).toBe('wt-alpha')
      expect(muse1.sessions[0].totalInputTokens).toBe(80)

      expect(openCode1.sessions).toHaveLength(1)
      expect(openCode1.sessions[0].primaryWorktreeId).toBe('wt-alpha')
      expect(openCode1.sessions[0].totalInputTokens).toBe(320)

      expect(ag1.journalEntries).toHaveLength(1)
      expect(ag1.journalEntries[0].totalTokens).toBe(190)

      // 2. Warm cache hit with projectionBasis produces exact canonical equivalence.
      const [claudeWarm, codexWarm] = await Promise.all([
        scanClaudeUsageOnWorker(
          (body) => client.scan(body.providerId === 'claude' ? { ...body, profileDirs: [] } : body),
          worktrees,
          cacheRef('claude', 7, fp1),
          claude1
        ),
        scanCodexUsageOnWorker(
          (body) => client.scan(body),
          worktrees,
          cacheRef('codex', 8, fp1),
          codex1
        )
      ])
      expect(canonical(claudeWarm.sessions)).toEqual(canonical(claude1.sessions))
      expect(canonical(claudeWarm.dailyAggregates)).toEqual(canonical(claude1.dailyAggregates))
      expect(canonical(codexWarm.sessions)).toEqual(canonical(codex1.sessions))
      expect(canonical(codexWarm.dailyAggregates)).toEqual(canonical(codex1.dailyAggregates))

      // 3. Incremental append matches a fresh cold scan with empty sidecar byte-for-byte.
      await appendFile(claudeFile, `${claudeTurnLine('msg-2', wtAlpha, TS_2, 250)}\n`)
      await appendFile(codexFile, `${codexTokenLine(TS_2, 500, 120)}\n`)

      const [claudeInc, codexInc, claudeFresh, codexFresh] = await Promise.all([
        scanClaudeUsageOnWorker(
          (body) => client.scan(body.providerId === 'claude' ? { ...body, profileDirs: [] } : body),
          worktrees,
          cacheRef('claude', 7, fp1),
          claudeWarm
        ),
        scanCodexUsageOnWorker(
          (body) => client.scan(body),
          worktrees,
          cacheRef('codex', 8, fp1),
          codexWarm
        ),
        scanClaudeUsageOnWorker(
          (body) => client.scan(body.providerId === 'claude' ? { ...body, profileDirs: [] } : body),
          worktrees,
          cacheRef('claude-fresh', 7, fp1)
        ),
        scanCodexUsageOnWorker(
          (body) => client.scan(body),
          worktrees,
          cacheRef('codex-fresh', 8, fp1)
        )
      ])
      expect(claudeInc.sessions[0].totalInputTokens).toBe(350)
      expect(codexInc.sessions[0].totalInputTokens).toBe(500)
      expect(canonical(claudeInc.sessions)).toEqual(canonical(claudeFresh.sessions))
      expect(canonical(claudeInc.dailyAggregates)).toEqual(canonical(claudeFresh.dailyAggregates))
      expect(canonical(codexInc.sessions)).toEqual(canonical(codexFresh.sessions))
      expect(canonical(codexInc.dailyAggregates)).toEqual(canonical(codexFresh.dailyAggregates))

      // 4. Worktree displayName change invalidates affected cached sources and re-attributes.
      const renamedWorktrees: UsageScanWorktreeRef[] = [
        { repoId: 'repo-1', worktreeId: 'wt-alpha', path: wtAlpha, displayName: 'alpha-v2' }
      ]
      const fp2 = fingerprintFor(renamedWorktrees)
      const codexRenamed = await scanCodexUsageOnWorker(
        (body) => client.scan(body),
        renamedWorktrees,
        cacheRef('codex', 8, fp2),
        codexInc
      )
      expect(codexRenamed.dailyAggregates[0].projectLabel).toBe('alpha-v2')

      // 5. Corrupted sidecar cache + malformed JSONL line recover cleanly without blocking sibling providers.
      await writeFile(cacheRef('codex', 8, fp2).path, '{corrupt-sidecar-json')
      await appendFile(codexFile, '{truncated malformed json line\n')
      const [codexRecovered, museSibling] = await Promise.all([
        scanCodexUsageOnWorker(
          (body) => client.scan(body),
          renamedWorktrees,
          cacheRef('codex', 8, fp2)
        ),
        scanMuseUsageOnWorker(
          (body) => client.scan(body),
          renamedWorktrees,
          cacheRef('muse', 3, fp2)
        )
      ])
      expect(codexRecovered.sessions[0].totalInputTokens).toBe(500)
      expect(museSibling.sessions[0].totalInputTokens).toBe(80)
    } finally {
      if (prevHome === undefined) {
        delete process.env.HOME
      } else {
        process.env.HOME = prevHome
      }
      await client.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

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
      expect(report).not.toHaveProperty('processedFiles')
      expect(report.sessions).toEqual([{ sessionId: 'legacy-1' }])
      const sidecarExists = await readFile(usageSourceCachePath(legacyCacheFile))
      expect(sidecarExists.byteLength).toBeGreaterThan(0)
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
    const prevHome = process.env.HOME
    process.env.HOME = fakeHome
    const brokenClient = new UsageScanWorkerClient({
      workerFactory: () =>
        spawnWorkerThread(entry, {
          name: 'tavro-usage-scan',
          env: {
            ...process.env,
            HOME: fakeHome,
            TAVRO_USER_DATA_PATH: join(fakeHome, 'user-data'),
            TAVRO_RUST_RUNTIME_PATH: join(dir, 'nonexistent-tavro-rust')
          }
        })
    })
    try {
      await expect(
        scanCodexUsageOnWorker((body) => brokenClient.scan(body), [], {
          path: join(dir, 'missing-bin-sources.json'),
          schemaVersion: 8,
          worktreeFingerprint: '[]'
        })
      ).rejects.toThrow()
    } finally {
      if (prevHome === undefined) {
        delete process.env.HOME
      } else {
        process.env.HOME = prevHome
      }
      await brokenClient.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  }, 30_000)
})
