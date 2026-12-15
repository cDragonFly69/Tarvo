import { RustMultiplexServiceWorker } from '../rust-runtime/rust-multiplex-client'
import type { BotChangeScope } from '../../shared/bots/bot-change-scope'
import type { BotWorkerSummary } from '../../shared/bots/bot-work-list'
import type { SqliteRow } from '../sqlite/sqlite-statement'
import type { BotActiveWorkSection } from './bot-active-work'
import type { BotWorkRow } from './bot-work-store'

export type RustReducedBotChangeNotice = {
  notice: BotChangeScope
  urgent: boolean
  flushImmediately: boolean
  bypassReadInterval: boolean
}

export type RustAgentPhaseChangeInput = {
  kind: string
  to?: string
  phase?: string
  botIdFromWorkspace?: string | null
  botIdFromPane?: string | null
  workerPane: boolean
  everyBotRead?: boolean
  groupId?: string | null
}

export type RustClassifiedPhaseChange = {
  ignore: boolean
  urgent: boolean
  scopes: BotChangeScope[]
}

export type RustActiveWorkItemInput = {
  number: number
  title: string | null
  status: string
  lastActivityAt: number
  lastEventId: string
  snoozedUntil: number | null
  links: readonly {
    kind: string
    ref?: string
    latest?: string | null
    state?: string
    active?: boolean
    pr?: { shown?: boolean; number?: number } | null
  }[]
  wait: { text: string } | null
  chat?: { id: string } | null
  question?: {
    gist?: string | null
    decisions?: readonly { question: string }[] | null
  } | null
}

export type RustActiveWorkProjectionInput = {
  items: readonly RustActiveWorkItemInput[]
  workers: readonly Pick<BotWorkerSummary, 'dispatchId' | 'title' | 'state' | 'pr'>[]
  unread?: number
  now: number
  cliCommand: string
}

type BotProjectionRequest =
  | { op: 'reduce_bot_change_notices'; scopes: readonly BotChangeScope[] }
  | ({ op: 'classify_bot_phase_change' } & RustAgentPhaseChangeInput)
  | { op: 'normalize_bot_work_rows'; rows: readonly SqliteRow[] }
  | ({ op: 'project_bot_active_work' } & RustActiveWorkProjectionInput)

type BotProjectionResponse = {
  ok?: boolean
  error?: string
  notice?: BotChangeScope
  urgent?: boolean
  flushImmediately?: boolean
  bypassReadInterval?: boolean
  ignore?: boolean
  scopes?: BotChangeScope[]
  rows?: BotWorkRow[]
  section?: BotActiveWorkSection
}

let sharedWorker: RustMultiplexServiceWorker<BotProjectionRequest, BotProjectionResponse> | null =
  null

function getBotProjectionWorker(): RustMultiplexServiceWorker<
  BotProjectionRequest,
  BotProjectionResponse
> {
  if (!sharedWorker) {
    sharedWorker = new RustMultiplexServiceWorker<BotProjectionRequest, BotProjectionResponse>({
      service: 'tools-policy-ops'
    })
  }
  return sharedWorker
}

export function createRustBotProjectionClient(executable?: string) {
  const worker = executable
    ? new RustMultiplexServiceWorker<BotProjectionRequest, BotProjectionResponse>({
        service: 'tools-policy-ops',
        executable
      })
    : getBotProjectionWorker()

  return {
    async reduceBotChangeNotices(
      scopes: readonly BotChangeScope[],
      signal?: AbortSignal
    ): Promise<RustReducedBotChangeNotice> {
      const res = await worker.request({ op: 'reduce_bot_change_notices', scopes }, signal)
      if (!res.notice) {
        throw new Error('tavro-rust tools-policy-ops returned empty reduced bot change notice')
      }
      return {
        notice: res.notice,
        urgent: Boolean(res.urgent),
        flushImmediately: Boolean(res.flushImmediately),
        bypassReadInterval: Boolean(res.bypassReadInterval)
      }
    },

    async classifyBotPhaseChange(
      input: RustAgentPhaseChangeInput,
      signal?: AbortSignal
    ): Promise<RustClassifiedPhaseChange> {
      const res = await worker.request({ op: 'classify_bot_phase_change', ...input }, signal)
      return {
        ignore: Boolean(res.ignore),
        urgent: Boolean(res.urgent),
        scopes: res.scopes ?? []
      }
    },

    async normalizeBotWorkRows(
      rows: readonly SqliteRow[],
      signal?: AbortSignal
    ): Promise<BotWorkRow[]> {
      const res = await worker.request({ op: 'normalize_bot_work_rows', rows }, signal)
      if (!res.rows) {
        throw new Error('tavro-rust tools-policy-ops returned empty normalized bot work rows')
      }
      return res.rows
    },

    async projectBotActiveWork(
      input: RustActiveWorkProjectionInput,
      signal?: AbortSignal
    ): Promise<BotActiveWorkSection> {
      const res = await worker.request({ op: 'project_bot_active_work', ...input }, signal)
      if (!res.section) {
        throw new Error('tavro-rust tools-policy-ops returned empty bot active work section')
      }
      return res.section
    },

    dispose(): void {
      if (executable) {
        worker.dispose()
      }
    }
  }
}

export function reduceBotChangeNoticesViaRust(
  scopes: readonly BotChangeScope[],
  signal?: AbortSignal
): Promise<RustReducedBotChangeNotice> {
  return createRustBotProjectionClient().reduceBotChangeNotices(scopes, signal)
}

export function classifyBotPhaseChangeViaRust(
  input: RustAgentPhaseChangeInput,
  signal?: AbortSignal
): Promise<RustClassifiedPhaseChange> {
  return createRustBotProjectionClient().classifyBotPhaseChange(input, signal)
}

export function normalizeBotWorkRowsViaRust(
  rows: readonly SqliteRow[],
  signal?: AbortSignal
): Promise<BotWorkRow[]> {
  return createRustBotProjectionClient().normalizeBotWorkRows(rows, signal)
}

export function projectBotActiveWorkViaRust(
  input: RustActiveWorkProjectionInput,
  signal?: AbortSignal
): Promise<BotActiveWorkSection> {
  return createRustBotProjectionClient().projectBotActiveWork(input, signal)
}
