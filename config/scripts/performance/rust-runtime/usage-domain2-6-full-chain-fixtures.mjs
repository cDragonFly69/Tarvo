import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { runProcessSync } from '@tavro/process-host'

const BASE_TS_SEC = Math.floor(Date.parse('2026-12-08T12:00:00.000Z') / 1000)

export function digest(text) {
  return createHash('sha256').update(text).digest('hex')
}

export function canonical(value) {
  if (Array.isArray(value)) {
    return value.map(canonical)
  }
  if (value instanceof Map) {
    return canonical(
      Object.fromEntries(
        [...value.entries()].sort(([a], [b]) => String(a).localeCompare(String(b)))
      )
    )
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)])
    )
  }
  return value
}

function encodeVarint(value) {
  let n = BigInt(value)
  const out = []
  while (n >= 0x80n) {
    out.push(Number((n & 0x7fn) | 0x80n))
    n >>= 7n
  }
  out.push(Number(n))
  return out
}

function fieldVarint(fieldNumber, value) {
  return Uint8Array.from([
    ...encodeVarint((BigInt(fieldNumber) << 3n) | 0n),
    ...encodeVarint(value)
  ])
}

function fieldBytes(fieldNumber, payload) {
  const header = encodeVarint((BigInt(fieldNumber) << 3n) | 2n)
  const length = encodeVarint(payload.length)
  const out = new Uint8Array(header.length + length.length + payload.length)
  out.set(header, 0)
  out.set(length, header.length)
  out.set(payload, header.length + length.length)
  return out
}

function encodeString(fieldNumber, value) {
  return fieldBytes(fieldNumber, new TextEncoder().encode(value))
}

function concatBytes(...chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

export function seedAntigravityExternalDbs(fakeHome, dbStart, dbCount, rowsPerDb) {
  const convDir = join(fakeHome, '.gemini', 'antigravity', 'conversations')
  mkdirSync(convDir, { recursive: true })
  const fallbackDate = new Date(Date.parse('2026-12-08T10:00:00.000Z'))
  for (let d = dbStart; d < dbStart + dbCount; d++) {
    const dbPath = join(convDir, `session-${String(d).padStart(3, '0')}.db`)
    const db = new DatabaseSync(dbPath)
    try {
      db.exec('CREATE TABLE steps(idx INTEGER, metadata BLOB);')
      db.exec('BEGIN')
      const insert = db.prepare('INSERT INTO steps VALUES (?, ?)')
      for (let i = 0; i < rowsPerDb; i++) {
        const tsMsg = fieldVarint(1, BASE_TS_SEC + d * 600 + i)
        const dedupeBucket = i % 10 === 0 ? `shared-${d % 2}-${i}` : `uniq-${d}-${i}`
        const usage = concatBytes(
          fieldVarint(1, i % 3 === 0 ? 1026 : i % 3 === 1 ? 1036 : 9999),
          fieldVarint(2, 100 + (i % 50)),
          fieldVarint(3, 30 + (i % 20)),
          fieldVarint(4, 10),
          fieldVarint(5, 40),
          fieldVarint(9, 8),
          encodeString(11, dedupeBucket)
        )
        const meta = concatBytes(
          fieldBytes(1, tsMsg),
          fieldBytes(6, usage),
          fieldVarint(14, i % 3 === 0 ? 1026 : i % 3 === 1 ? 1036 : 9999)
        )
        insert.run(i, meta)
      }
      db.exec('COMMIT')
    } finally {
      db.close()
    }
    utimesSync(dbPath, fallbackDate, fallbackDate)
  }
}

export function appendIncrementalEvents(fakeHome, wtAlpha) {
  const appendBase = Date.parse('2026-12-08T18:00:00.000Z')
  const xdgData = join(fakeHome, '.local', 'share')
  const userData = join(fakeHome, 'tavro-user-data')

  for (const idx of [0, 1]) {
    const cFile = join(fakeHome, '.claude', 'projects', 'scale', `claude-scale-${idx}.jsonl`)
    const cLines = []
    for (let t = 0; t < 50; t++) {
      cLines.push(
        JSON.stringify({
          type: 'assistant',
          sessionId: `claude-scale-${idx}`,
          cwd: wtAlpha,
          timestamp: new Date(appendBase + t * 1000).toISOString(),
          message: {
            id: `msg-inc-${idx}-${t}`,
            model: 'claude-sonnet-4-6',
            usage: {
              input_tokens: 110,
              output_tokens: 35,
              cache_read_input_tokens: 10,
              cache_creation_input_tokens: 5
            }
          }
        })
      )
    }
    appendFileSync(cFile, `${cLines.join('\n')}\n`, 'utf8')

    const xFile = join(
      fakeHome,
      '.codex',
      'sessions',
      '2026',
      '12',
      '08',
      `rollout-scale-${idx}.jsonl`
    )
    const xLines = []
    let totalIn = 40000
    let totalOut = 10000
    for (let t = 0; t < 50; t++) {
      totalIn += 160
      totalOut += 40
      xLines.push(
        JSON.stringify({
          type: 'event_msg',
          timestamp: new Date(appendBase + t * 1000).toISOString(),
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
    appendFileSync(xFile, `${xLines.join('\n')}\n`, 'utf8')

    const mFile = join(
      xdgData,
      'muse',
      'sessions',
      '2026',
      '12',
      '08',
      `muse-scale-${idx}`,
      'session.jsonl'
    )
    const mLines = []
    for (let t = 0; t < 25; t++) {
      mLines.push(
        JSON.stringify({
          payload_type: 'runtime.session',
          recorded_at: (appendBase + (idx * 100 + t) * 1000) * 1000,
          payload: {
            event: {
              kind: 'model_completed',
              usage: { input_tokens: 95, output_tokens: 25 }
            }
          }
        })
      )
    }
    appendFileSync(mFile, `${mLines.join('\n')}\n`, 'utf8')
  }

  const ocDb = new DatabaseSync(join(xdgData, 'opencode', 'opencode.db'))
  try {
    const ins = ocDb.prepare(
      `INSERT INTO session_v2 (id, project_id, slug, directory, title, version, time_created, time_updated, agent, model, cost, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write) VALUES (?, 'p1', 's', ?, ?, '1.0', ?, ?, 'build', 'gpt-5', 0.02, ?, 60, 0, 15, 0)`
    )
    for (let s = 0; s < 10; s++) {
      ins.run(
        `oc-inc-${s}`,
        wtAlpha,
        `OC Inc ${s}`,
        appendBase + s * 1000,
        appendBase + s * 1000,
        300 + s
      )
    }
  } finally {
    ocDb.close()
  }

  const agDb = new DatabaseSync(join(userData, 'agent-session-domain.db'))
  try {
    const insRec = agDb.prepare('INSERT INTO agent_session_records VALUES (?, ?)')
    const insState = agDb.prepare('INSERT INTO journal_chat_state VALUES (?, ?, ?)')
    const insItem = agDb.prepare('INSERT INTO journal_items VALUES (?, ?, ?, ?, ?, ?)')
    for (let s = 0; s < 10; s++) {
      insRec.run(`ag-inc-${s}`, JSON.stringify({ provider: 'antigravity' }))
      insState.run(`ag-inc-${s}`, 'ep-1', 1)
      insItem.run(
        `ag-inc-${s}`,
        'turn-1',
        1,
        'turn',
        1,
        JSON.stringify({
          body: {
            kind: 'turn',
            state: 'completed',
            completedAt: appendBase + s * 1000,
            tokenUsage: {
              scope: 'turn',
              tokens: {
                inputTokens: 150 + s,
                cacheReadInputTokens: 15,
                cacheCreationInputTokens: 0,
                outputTokens: 40
              }
            }
          }
        })
      )
    }
  } finally {
    agDb.close()
  }

  seedAntigravityExternalDbs(fakeHome, 10, 2, 25)
}

export function sampleProcessTreeRss(rootPid) {
  const res = runProcessSync({
    program: '/bin/ps',
    args: ['-ax', '-o', 'pid=,ppid=,rss=,comm='],
    maxOutputBytes: 4 * 1024 * 1024
  })
  if (res.code !== 0) {
    return { children: [], childrenRssBytes: 0 }
  }
  const byParent = new Map()
  for (const line of res.stdout.split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/)
    if (!match) {
      continue
    }
    const pid = Number(match[1])
    const ppid = Number(match[2])
    const rssBytes = Number(match[3]) * 1024
    const comm = match[4].trim()
    const list = byParent.get(ppid) ?? []
    list.push({ pid, ppid, rssBytes, comm })
    byParent.set(ppid, list)
  }
  const descendants = []
  const queue = [...(byParent.get(rootPid) ?? [])]
  while (queue.length > 0) {
    const proc = queue.shift()
    if (proc.comm === 'ps' || proc.comm.endsWith('/ps')) {
      continue
    }
    descendants.push(proc)
    const next = byParent.get(proc.pid)
    if (next) {
      queue.push(...next)
    }
  }
  return {
    children: descendants,
    childrenRssBytes: descendants.reduce((sum, item) => sum + item.rssBytes, 0)
  }
}

export function stripWallClockFromSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') {
    return snapshot
  }
  return {
    ...snapshot,
    scanState: snapshot.scanState
      ? { ...snapshot.scanState, lastScanStartedAt: null, lastScanCompletedAt: null }
      : snapshot.scanState
  }
}

export function stripWallClockFromOverview(overview) {
  return {
    ...overview,
    lastUpdatedAt: null,
    providers: overview.providers.map((provider) => ({ ...provider, lastScanCompletedAt: null }))
  }
}

export function readNormalizedPersistedCaches(userData) {
  const readJsonIfExists = (filePath) =>
    existsSync(filePath) ? JSON.parse(readFileSync(filePath, 'utf8')) : null
  const stripSourceVolatile = (data) => {
    if (!data || typeof data !== 'object' || !Array.isArray(data.sources)) {
      return data
    }
    return {
      ...data,
      sources: data.sources.map((entry) => {
        if (!entry || typeof entry !== 'object') {
          return entry
        }
        const { mtimeMs: _m, ...rest } = entry
        return rest
      })
    }
  }
  const agCache = readJsonIfExists(join(userData, 'tavro-antigravity-usage-cache.json'))
  const normalizedAgCache = agCache
    ? {
        version: agCache.version,
        databaseCount: Object.keys(agCache.databases ?? {}).length,
        entries: Object.entries(agCache.databases ?? {})
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([dbPath, entry]) => ({
            dbPath,
            modelHint: entry.modelHint ?? null,
            recordCount: entry.records?.length ?? 0
          }))
      }
    : null

  return {
    claude: stripSourceVolatile(
      readJsonIfExists(join(userData, 'tavro-claude-usage.sources.json'))
    ),
    codex: stripSourceVolatile(readJsonIfExists(join(userData, 'tavro-codex-usage.sources.json'))),
    muse: stripSourceVolatile(readJsonIfExists(join(userData, 'tavro-muse-usage.sources.json'))),
    opencode: stripSourceVolatile(
      readJsonIfExists(join(userData, 'tavro-opencode-usage.sources.json'))
    ),
    antigravity: normalizedAgCache
  }
}
