import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function buildCoreJsonlFixture(filePath, eventCount, sessionCount) {
  const baseMs = Date.parse('2026-12-08T00:00:00.000Z')
  const lines = []
  for (let index = 0; index < eventCount; index++) {
    const sessionIndex = index % sessionCount
    const ts = new Date(baseMs + index * 1000).toISOString()
    lines.push(
      JSON.stringify({
        sessionId: `codex-core-${sessionIndex}`,
        timestamp: ts,
        day: ts.slice(0, 10),
        model: index % 2 === 0 ? 'gpt-5-codex' : 'gpt-5.4',
        cwd: `/workspace/repo-${sessionIndex % 5}`,
        repoId: `repo-${sessionIndex % 5}`,
        worktreeId: `wt-${sessionIndex % 5}`,
        projectKey: `worktree:wt-${sessionIndex % 5}`,
        projectLabel: `repo-${sessionIndex % 5}`,
        inputTokens: 120 + (index % 50),
        cachedInputTokens: 20 + (index % 10),
        outputTokens: 40 + (index % 25),
        reasoningOutputTokens: 5,
        totalTokens: 160 + (index % 75),
        hasInferredPricing: false,
        longContextInputTokens: 0,
        longContextCachedInputTokens: 0,
        longContextOutputTokens: 0
      })
    )
  }
  writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8')
}

export function buildSingleRolloutFixture(filePath, eventCount, wtPath) {
  const baseMs = Date.parse('2026-12-08T00:00:00.000Z')
  const lines = [
    JSON.stringify({ type: 'session_meta', payload: { id: 'codex-ipc-1', cwd: wtPath } }),
    JSON.stringify({
      type: 'turn_context',
      payload: { turn_id: 'turn-1', cwd: wtPath, model: 'gpt-5-codex' }
    })
  ]
  let totalInput = 0
  let totalOutput = 0
  for (let index = 0; index < eventCount; index++) {
    totalInput += 100 + (index % 30)
    totalOutput += 25 + (index % 15)
    lines.push(
      JSON.stringify({
        type: 'event_msg',
        timestamp: new Date(baseMs + index * 1000).toISOString(),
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
    )
  }
  writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8')
}

export function buildMultiProviderCorpus(fakeHome, wtAlpha) {
  const userData = join(fakeHome, 'tavro-user-data')
  const xdgData = join(fakeHome, '.local', 'share')
  const baseMs = Date.parse('2026-12-08T10:00:00.000Z')

  const claudeDir = join(fakeHome, '.claude', 'projects', 'scale')
  mkdirSync(claudeDir, { recursive: true })
  for (let f = 0; f < 20; f++) {
    const file = join(claudeDir, `claude-scale-${f}.jsonl`)
    const lines = []
    for (let t = 0; t < 100; t++) {
      lines.push(
        JSON.stringify({
          type: 'assistant',
          sessionId: `claude-scale-${f}`,
          cwd: wtAlpha,
          timestamp: new Date(baseMs + (f * 100 + t) * 1000).toISOString(),
          message: {
            id: `msg-${f}-${t}`,
            model: 'claude-sonnet-4-6',
            usage: {
              input_tokens: 100 + (t % 20),
              output_tokens: 30 + (t % 10),
              cache_read_input_tokens: 15,
              cache_creation_input_tokens: 5
            }
          }
        })
      )
    }
    writeFileSync(file, `${lines.join('\n')}\n`, 'utf8')
  }

  const codexDir = join(fakeHome, '.codex', 'sessions', '2026', '12', '08')
  mkdirSync(codexDir, { recursive: true })
  for (let f = 0; f < 20; f++) {
    const file = join(codexDir, `rollout-scale-${f}.jsonl`)
    const lines = [
      JSON.stringify({ type: 'session_meta', payload: { id: `codex-scale-${f}`, cwd: wtAlpha } }),
      JSON.stringify({
        type: 'turn_context',
        payload: { turn_id: `turn-${f}`, cwd: wtAlpha, model: 'gpt-5-codex' }
      })
    ]
    let totalIn = 0
    let totalOut = 0
    for (let t = 0; t < 200; t++) {
      totalIn += 150 + (t % 40)
      totalOut += 35 + (t % 10)
      lines.push(
        JSON.stringify({
          type: 'event_msg',
          timestamp: new Date(baseMs + (f * 200 + t) * 1000).toISOString(),
          payload: {
            type: 'token_count',
            info: {
              total_token_usage: {
                input_tokens: totalIn,
                cached_input_tokens: 0,
                output_tokens: totalOut,
                reasoning_output_tokens: 0,
                total_tokens: totalIn + totalOut
              }
            }
          }
        })
      )
    }
    writeFileSync(file, `${lines.join('\n')}\n`, 'utf8')
  }

  for (let f = 0; f < 10; f++) {
    const museDir = join(xdgData, 'muse', 'sessions', '2026', '12', '08', `muse-scale-${f}`)
    mkdirSync(museDir, { recursive: true })
    const lines = [
      JSON.stringify({
        payload_type: 'runtime.session.metadata',
        payload: { record: { workspace_root: wtAlpha, model_id: 'muse-1' } }
      })
    ]
    for (let t = 0; t < 100; t++) {
      lines.push(
        JSON.stringify({
          payload_type: 'runtime.session',
          recorded_at: (baseMs + (f * 100 + t) * 1000) * 1000,
          payload: {
            event: {
              kind: 'model_completed',
              usage: { input_tokens: 90 + (t % 15), output_tokens: 20 }
            }
          }
        })
      )
    }
    writeFileSync(join(museDir, 'session.jsonl'), `${lines.join('\n')}\n`, 'utf8')
  }

  const openCodeDb = join(xdgData, 'opencode', 'opencode.db')
  mkdirSync(dirname(openCodeDb), { recursive: true })
  const ocDb = new DatabaseSync(openCodeDb)
  try {
    ocDb.exec(`
      CREATE TABLE project (id TEXT PRIMARY KEY, worktree TEXT NOT NULL, vcs TEXT, name TEXT, icon_url TEXT, icon_color TEXT, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, time_initialized INTEGER, sandboxes TEXT NOT NULL, commands TEXT, icon_url_override TEXT);
      CREATE TABLE session_v2 (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, workspace_id TEXT, parent_id TEXT, fork_session_id TEXT, fork_boundary TEXT, slug TEXT NOT NULL, directory TEXT NOT NULL, path TEXT, title TEXT, version TEXT NOT NULL, share_url TEXT, summary_additions INTEGER, summary_deletions INTEGER, summary_files INTEGER, summary_diffs TEXT, metadata TEXT, cost REAL DEFAULT 0 NOT NULL, tokens_input INTEGER DEFAULT 0 NOT NULL, tokens_output INTEGER DEFAULT 0 NOT NULL, tokens_reasoning INTEGER DEFAULT 0 NOT NULL, tokens_cache_read INTEGER DEFAULT 0 NOT NULL, tokens_cache_write INTEGER DEFAULT 0 NOT NULL, revert TEXT, permission TEXT, agent TEXT, model TEXT, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, time_compacting INTEGER, time_archived INTEGER);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
    `)
    ocDb
      .prepare(
        `INSERT INTO project (id, worktree, name, time_created, time_updated, sandboxes) VALUES ('p1', ?, 'scale', ?, ?, '[]')`
      )
      .run(wtAlpha, baseMs, baseMs)
    const ins = ocDb.prepare(
      `INSERT INTO session_v2 (id, project_id, slug, directory, title, version, time_created, time_updated, agent, model, cost, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write) VALUES (?, 'p1', 's', ?, ?, '1.0', ?, ?, 'build', 'gpt-5', 0.01, ?, 50, 0, 10, 0)`
    )
    for (let s = 0; s < 50; s++) {
      ins.run(`oc-scale-${s}`, wtAlpha, `OC ${s}`, baseMs + s * 1000, baseMs + s * 1000, 200 + s)
    }
  } finally {
    ocDb.close()
  }

  mkdirSync(userData, { recursive: true })
  const agDb = new DatabaseSync(join(userData, 'agent-session-domain.db'))
  try {
    agDb.exec(`
      CREATE TABLE agent_session_records(session_id TEXT, record_json TEXT);
      CREATE TABLE journal_chat_state(session_id TEXT, epoch TEXT, last_sequence INTEGER);
      CREATE TABLE journal_items(session_id TEXT, item_id TEXT, revision INTEGER, kind TEXT, root INTEGER, payload_json TEXT);
    `)
    const insRec = agDb.prepare('INSERT INTO agent_session_records VALUES (?, ?)')
    const insState = agDb.prepare('INSERT INTO journal_chat_state VALUES (?, ?, ?)')
    const insItem = agDb.prepare('INSERT INTO journal_items VALUES (?, ?, ?, ?, ?, ?)')
    for (let s = 0; s < 50; s++) {
      insRec.run(`ag-scale-${s}`, JSON.stringify({ provider: 'antigravity' }))
      insState.run(`ag-scale-${s}`, 'ep-1', 1)
      insItem.run(
        `ag-scale-${s}`,
        'turn-1',
        1,
        'turn',
        1,
        JSON.stringify({
          body: {
            kind: 'turn',
            state: 'completed',
            completedAt: baseMs + s * 1000,
            tokenUsage: {
              scope: 'turn',
              tokens: {
                inputTokens: 120 + s,
                cacheReadInputTokens: 10,
                cacheCreationInputTokens: 0,
                outputTokens: 30
              }
            }
          }
        })
      )
    }
  } finally {
    agDb.close()
  }
}
