import { appendFile, mkdir, readFile, utimes, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import Database from '../../sqlite/sync-database'
import { writeOpenCodeUsageDatabase } from '../../opencode-usage/opencode-usage-sqlite-fixture'

export const TS_1 = '2026-12-09T01:00:00.000Z'
export const TS_2 = '2026-12-09T01:05:00.000Z'
// Cross the 12 KiB checkpoint threshold without adding a usage event.
const CHECKPOINT_BODY = 'x'.repeat(13_000)

export function claudeTurnLine(
  id: string,
  cwd: string,
  timestamp: string,
  inputTokens: number
): string {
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

export function codexTokenLine(timestamp: string, totalInput: number, totalOutput: number): string {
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

function museTurnLine(timestamp: string, inputTokens: number, outputTokens: number): string {
  return JSON.stringify({
    payload_type: 'runtime.session',
    recorded_at: Date.parse(timestamp) * 1000,
    payload: {
      event: {
        kind: 'model_completed',
        usage: { input_tokens: inputTokens, output_tokens: outputTokens }
      }
    }
  })
}

function insertJournalTurn(
  db: Database,
  itemId: string,
  revision: number,
  timestamp: string,
  inputTokens: number,
  outputTokens: number
): void {
  db.prepare('INSERT INTO journal_items VALUES (?, ?, ?, ?, ?, ?)').run(
    'ag-e2e-1',
    itemId,
    revision,
    'turn',
    1,
    JSON.stringify({
      body: {
        kind: 'turn',
        state: 'completed',
        completedAt: Date.parse(timestamp),
        tokenUsage: {
          scope: 'turn',
          tokens: {
            inputTokens,
            cacheReadInputTokens: 10,
            cacheCreationInputTokens: 0,
            outputTokens
          }
        }
      }
    })
  )
}

async function externalStep(index: number): Promise<Buffer> {
  const fixture: { externalBlobs: { db3: { steps: { idx: number; dataBase64: string }[] } } } =
    JSON.parse(
      await readFile(
        resolve('native/tavro-rust/crates/tavro-usage/tests/fixtures/antigravity-usage.json'),
        'utf8'
      )
    )
  const row = fixture.externalBlobs.db3.steps.find((item) => item.idx === index)
  if (!row) {
    throw new Error(`Missing frozen Antigravity step ${index}`)
  }
  return Buffer.from(row.dataBase64, 'base64')
}

export async function seedAllProviders(fakeHome: string, wtAlpha: string) {
  const userData = join(fakeHome, 'tavro-user-data')
  const xdgData = join(fakeHome, '.local', 'share')

  // 1. Claude transcript
  const claudeDir = join(fakeHome, '.claude', 'projects', 'alpha')
  await mkdir(claudeDir, { recursive: true })
  const claudeFile = join(claudeDir, 'claude-e2e-1.jsonl')
  await writeFile(
    claudeFile,
    `${[
      JSON.stringify({ type: 'user', message: { content: CHECKPOINT_BODY } }),
      claudeTurnLine('msg-1', wtAlpha, TS_1, 100)
    ].join('\n')}\n`
  )

  // 2. Codex rollout
  const codexDir = join(fakeHome, '.codex', 'sessions', '2026', '12', '09')
  await mkdir(codexDir, { recursive: true })
  const codexFile = join(codexDir, 'rollout-e2e-1.jsonl')
  await writeFile(
    codexFile,
    `${[
      JSON.stringify({ type: 'session_meta', payload: { id: 'codex-e2e-1', cwd: wtAlpha } }),
      JSON.stringify({ type: 'response_item', payload: { text: CHECKPOINT_BODY } }),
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
      museTurnLine(TS_1, 80, 20)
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
  await utimes(openCodeDb, new Date(TS_1), new Date(TS_1))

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
    insertJournalTurn(agDb, 'turn-1', 1, TS_1, 150, 30)
  } finally {
    agDb.close()
  }

  const antigravityDir = join(fakeHome, '.antigravity', 'conversations')
  await mkdir(antigravityDir, { recursive: true })
  const antigravityDb = join(antigravityDir, 'ag-external.db')
  const firstStep = await externalStep(3)
  const externalDb = new Database(antigravityDb)
  try {
    externalDb.exec('CREATE TABLE steps(idx INTEGER, metadata BLOB)')
    externalDb.prepare('INSERT INTO steps VALUES (?, ?)').run(3, firstStep)
  } finally {
    externalDb.close()
  }
  await utimes(antigravityDb, new Date(TS_1), new Date(TS_1))
  return {
    userData,
    xdgData,
    claudeFile,
    codexFile,
    museFile,
    openCodeDb,
    antigravityDir,
    antigravityDb
  }
}

export async function appendAllProviders(
  corpus: Awaited<ReturnType<typeof seedAllProviders>>,
  worktree: string
): Promise<void> {
  await appendFile(
    corpus.claudeFile,
    `${[
      claudeTurnLine('msg-1', worktree, TS_1, 150),
      claudeTurnLine('msg-2', worktree, TS_2, 250)
    ].join('\n')}\n`
  )
  await appendFile(corpus.codexFile, `${codexTokenLine(TS_2, 500, 120)}\n`)
  await appendFile(corpus.museFile, `${museTurnLine(TS_2, 120, 30)}\n`)
  const openCode = new Database(corpus.openCodeDb)
  try {
    openCode
      .prepare(
        'UPDATE session_v2 SET tokens_input = ?, tokens_output = ?, cost = ?, time_updated = ? WHERE id = ?'
      )
      .run(550, 90, 0.02, Date.parse(TS_2), 'oc-e2e-1')
  } finally {
    openCode.close()
  }
  await utimes(corpus.openCodeDb, new Date(TS_2), new Date(TS_2))
  const journal = new Database(join(corpus.userData, 'agent-session-domain.db'))
  try {
    journal.exec('BEGIN')
    insertJournalTurn(journal, 'turn-1', 2, TS_1, 200, 40)
    insertJournalTurn(journal, 'turn-2', 1, TS_2, 270, 50)
    journal
      .prepare('UPDATE journal_chat_state SET last_sequence = ? WHERE session_id = ?')
      .run(3, 'ag-e2e-1')
    journal.exec('COMMIT')
  } finally {
    journal.close()
  }
  const nextStep = await externalStep(2)
  const external = new Database(corpus.antigravityDb)
  try {
    external.prepare('INSERT INTO steps VALUES (?, ?)').run(2, nextStep)
  } finally {
    external.close()
  }
  await utimes(corpus.antigravityDb, new Date(TS_2), new Date(TS_2))
}
