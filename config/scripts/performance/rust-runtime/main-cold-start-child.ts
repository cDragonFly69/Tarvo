import { performance } from 'node:perf_hooks'
import Database from '../../../../src/main/sqlite/sync-database.ts'

const SyncDatabaseCtor = (Database as unknown as { default?: typeof Database }).default ?? Database
import { loadAgentSessionStoreRows } from '../../../../src/main/runtime/agent-session/records/agent-session-record-rows.ts'
import { projectAgentSessionDomainList } from '../../../../src/main/runtime/agent-session/records/agent-session-domain-list-projection-test-reference.ts'
import {
  invokeAgentSessionDomainList,
  queryAllAgentSessionDomainList
} from '../../../../src/main/rust-runtime/agent-session-domain-test-reference.ts'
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

function arg(name: string): string {
  const index = process.argv.indexOf(name)
  const value = index === -1 ? undefined : process.argv[index + 1]
  if (value === undefined) {
    throw new Error(`missing ${name}`)
  }
  return value
}

function percentile(sorted: number[], fraction: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))
  return sorted[index] ?? 0
}

function summarize(samples: number[]): { median: number; p95: number; min: number; mean: number } {
  const sorted = [...samples].sort((left, right) => left - right)
  const mean = samples.reduce((total, value) => total + value, 0) / Math.max(1, samples.length)
  return {
    median: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    min: sorted[0] ?? 0,
    mean
  }
}

type MeasuredResult = {
  arm: string
  reps: number
  ms: { median: number; p95: number; min: number; mean: number }
  heapDeltaBytes: { median: number; p95: number; min: number; mean: number }
  rssDeltaBytes: { median: number; p95: number; min: number; mean: number }
  resultCount: number
  processSpawns: number
}

type Sample = { count: number; spawns?: number }
async function measureMemory(
  arm: string,
  reps: number,
  operation: () => Sample | Promise<Sample>,
  warmups = 2
): Promise<MeasuredResult> {
  const gc = globalThis.gc
  const collect = (): void => {
    if (typeof gc === 'function') {
      gc()
      gc()
    }
  }
  for (let index = 0; index < warmups; index += 1) {
    await operation()
  }
  collect()
  const durations: number[] = []
  const heapDeltas: number[] = []
  const rssDeltas: number[] = []
  let resultCount = 0
  let spawns = 0
  let retained: unknown
  for (let index = 0; index < reps; index += 1) {
    collect()
    const heapBefore = process.memoryUsage().heapUsed
    const rssBefore = process.memoryUsage().rss
    const startedAt = performance.now()
    const result = await operation()
    durations.push(performance.now() - startedAt)
    resultCount = result.count
    spawns = result.spawns ?? 0
    retained = result
    heapDeltas.push(process.memoryUsage().heapUsed - heapBefore)
    rssDeltas.push(process.memoryUsage().rss - rssBefore)
  }
  void retained
  return {
    arm,
    reps,
    ms: summarize(durations),
    heapDeltaBytes: summarize(heapDeltas),
    rssDeltaBytes: summarize(rssDeltas),
    resultCount,
    processSpawns: spawns
  }
}

function listAllTsReference(db: Database.Database): number {
  let cursor: string | undefined
  let count = 0
  for (let page = 0; page < 50; page += 1) {
    const result = projectAgentSessionDomainList(db, {
      id: page + 1,
      op: 'list',
      limit: 500,
      ...(cursor !== undefined ? { cursor } : {})
    })
    if (!result.ok) {
      throw new Error(result.error)
    }
    count += result.sessions.length
    if (!result.hasMore || result.nextCursor === null) {
      break
    }
    cursor = result.nextCursor
  }
  return count
}

const menuInput: MenuRuleInput = {
  platform: 'darwin',
  appUpdatesEnabled: true,
  publisherServicesEnabled: true,
  hasQuitHandler: false,
  hasQuitAndStopAllSessions: true
}
const rect: WindowRect = { x: 120, y: 80, width: 1280, height: 800 }
const displays: DisplayWorkArea[] = [{ x: 0, y: 0, width: 1728, height: 1117 }]
const handshakeRequests: DesktopStartupHandshakeRequest[] = [
  {
    id: 'startup-menu',
    command: 'menu-tray',
    payload: { op: 'evaluate_menu_state', input: menuInput }
  },
  {
    id: 'startup-window-bounds',
    command: 'window-bounds',
    payload: {
      op: 'has_visible_area',
      rect,
      minVisibleWidth: 440,
      minVisibleHeight: 280,
      displays
    }
  }
]

async function runHandshake(mode: 'separate' | 'batch'): Promise<Sample> {
  clearPrimedDesktopStartupHandshakeForTests()
  if (mode === 'batch') {
    await primeDesktopStartupHandshake(handshakeRequests)
  }
  const menu = rustEvaluateMenuState(menuInput)
  const visible = rustRectHasVisibleAreaOnAnyDisplay(rect, 440, 280, displays)
  if (!menu.isMac || visible !== true) {
    throw new Error('unexpected startup handshake result')
  }
  return { count: 2, spawns: mode === 'batch' ? 1 : 2 }
}

const arm = arg('--arm')
const dbPath = arg('--db')
const binary = arg('--binary')
process.env.TAVRO_RUST_RUNTIME_PATH = binary

async function main(): Promise<void> {
  let output: MeasuredResult
  switch (arm) {
    case 'baseline-records':
      output = await measureMemory(
        arm,
        5,
        () => {
          const db = new SyncDatabaseCtor(dbPath, { readonly: true })
          try {
            const state = loadAgentSessionStoreRows(db)
            return { count: state.records.size + state.unreadableRecords.size }
          } finally {
            db.close()
          }
        },
        1
      )
      break
    case 'ts-list-page': {
      const db = new SyncDatabaseCtor(dbPath, { readonly: true })
      output = await measureMemory(
        arm,
        10,
        () => {
          const result = projectAgentSessionDomainList(db, { id: 1, op: 'list', limit: 200 })
          if (!result.ok) {
            throw new Error(result.error)
          }
          return { count: result.sessions.length }
        },
        2
      )
      db.close()
      break
    }
    case 'rust-list-page':
      output = await measureMemory(
        arm,
        10,
        () => ({
          count: invokeAgentSessionDomainList(dbPath, { id: 1, op: 'list', limit: 200 }).sessions
            .length,
          spawns: 1
        }),
        2
      )
      break
    case 'ts-list-all': {
      const db = new SyncDatabaseCtor(dbPath, { readonly: true })
      output = await measureMemory(arm, 6, () => ({ count: listAllTsReference(db) }), 1)
      db.close()
      break
    }
    case 'rust-list-all':
      output = await measureMemory(
        arm,
        6,
        () => ({
          count: queryAllAgentSessionDomainList({ databasePath: dbPath, limit: 500 }).length,
          spawns: 4
        }),
        1
      )
      break
    case 'ts-changes': {
      const db = new SyncDatabaseCtor(dbPath, { readonly: true })
      output = await measureMemory(
        arm,
        10,
        () => {
          const result = projectAgentSessionDomainList(db, {
            id: 1,
            op: 'changes',
            limit: 200,
            cursor: 'chg:5000:0'
          })
          if (!result.ok) {
            throw new Error(result.error)
          }
          return { count: result.sessions.length }
        },
        2
      )
      db.close()
      break
    }
    case 'rust-changes':
      output = await measureMemory(
        arm,
        10,
        () => ({
          count: invokeAgentSessionDomainList(dbPath, {
            id: 1,
            op: 'changes',
            limit: 200,
            cursor: 'chg:5000:0'
          }).sessions.length,
          spawns: 1
        }),
        2
      )
      break
    case 'handshake-separate':
      output = await measureMemory(arm, 30, () => runHandshake('separate'), 2)
      break
    case 'handshake-batch':
      output = await measureMemory(arm, 30, () => runHandshake('batch'), 2)
      break
    default:
      throw new Error(`unknown arm: ${arm}`)
  }

  process.stdout.write(`${JSON.stringify(output)}\n`)
}
void main()
