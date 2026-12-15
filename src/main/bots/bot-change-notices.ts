import { structuredAgentSessionIdOfTab } from '../../shared/agent-session/view/structured-agent-session-tab'
import {
  addBotChange,
  botChangeNotice,
  pendingBotChanges,
  type BotChangeKind,
  type PendingBotChanges,
  type BotChangeScope,
  type BotNeedsYouCounts
} from '../../shared/bots/bot-change-scope'
import { parsePaneKey } from '../../shared/workspace-layout/stable-pane-id'
import {
  classifyBotPhaseChangeViaRust,
  reduceBotChangeNoticesViaRust,
  type RustReducedBotChangeNotice
} from './rust-bot-projection-client'

// `botsChanged` goes out on the next tick after a change, so an owner's click shows at once; later
// changes in the following quiet window go out together at its end, instead of one notice each. Each
// notice says which bots and which kinds of change it covers, so a reader of another bot skips it.

const BOT_CHANGE_NOTICE_DELAY_MS = 500

export type BotChangeNoticeDeps = {
  emit: (scope: BotChangeScope) => void
  /** A host without bots has no reader for the notice. */
  hasBots: () => boolean
  /** Counted for a notice that may move them, so no window re-reads the bot list for its badges; null
   *  when they can't be read. */
  needsYouCounts?: () => Promise<BotNeedsYouCounts | null>
  delayMs?: number
  /** Reduce pending change batches in Rust (`tavro-rust tools-policy-ops`); defaults to true in
   *  production hosts (where `needsYouCounts` is wired). Fails explicitly when the binary is missing. */
  useRustProjection?: boolean
  /** Override the Rust reducer for tests. */
  reduceBatch?: (scopes: readonly BotChangeScope[]) => Promise<RustReducedBotChangeNotice>
  /** Called when Rust reduction or notice emission fails. */
  onError?: (error: unknown) => void
}

function isUrgentNoticeScope(scope: BotChangeScope): boolean {
  return (
    scope.urgent === true ||
    scope.bypassReadInterval === true ||
    Boolean(scope.kinds?.includes('access')) ||
    Boolean(scope.needsYou && Object.values(scope.needsYou.counts).some((count) => count > 0))
  )
}

export class BotChangeNotices {
  private timer: ReturnType<typeof setTimeout> | null = null
  /** The changes no notice has covered yet, each kind with its own bots. */
  private pending: PendingBotChanges | null = null
  /** Raw scopes buffered for Rust batch reduction in production hosts. */
  private pendingScopes: BotChangeScope[] = []
  /** The last notice still waiting on its count: notices leave in order behind it. */
  private sending: Promise<void> | null = null

  constructor(private readonly deps: BotChangeNoticeDeps) {}

  private shouldUseRust(): boolean {
    return this.deps.useRustProjection ?? Boolean(this.deps.needsYouCounts)
  }

  /** A bot, its automations or the work that feeds its Activity may have changed: these bots (all
   *  when unnamed), and this kind of change (any when unnamed). */
  changed(scope: BotChangeScope = {}): void {
    if (!this.deps.hasBots()) {
      return
    }
    if (this.shouldUseRust()) {
      this.pendingScopes.push(scope)
    } else {
      this.pending ??= pendingBotChanges()
      addBotChange(this.pending, scope)
    }
    if (isUrgentNoticeScope(scope)) {
      if (this.timer) {
        clearTimeout(this.timer)
        this.timer = null
      }
      this.flushPending()
      return
    }
    if (!this.timer) {
      // The next tick, so one call's several writes go out as one notice.
      this.wait(0)
    }
  }

  private flushPending(): void {
    if (this.shouldUseRust()) {
      if (this.pendingScopes.length > 0) {
        const batch = this.pendingScopes
        this.pendingScopes = []
        this.sendReducedViaRust(batch)
        this.wait(this.deps.delayMs ?? BOT_CHANGE_NOTICE_DELAY_MS)
      }
      return
    }
    const pending = this.pending
    if (pending) {
      this.pending = null
      this.send(botChangeNotice(pending))
      this.wait(this.deps.delayMs ?? BOT_CHANGE_NOTICE_DELAY_MS)
    }
  }

  private wait(ms: number): void {
    this.timer = setTimeout(() => {
      this.timer = null
      this.flushPending()
    }, ms)
    this.timer.unref?.()
  }

  private sendReducedViaRust(batch: readonly BotChangeScope[]): void {
    const reduce = this.deps.reduceBatch ?? reduceBotChangeNoticesViaRust
    const reducedPromise = reduce(batch)
    const sending: Promise<void> = (this.sending ?? Promise.resolve())
      .then(() => reducedPromise)
      .then(async ({ notice, bypassReadInterval }) => {
        const count = this.deps.needsYouCounts
        const needsYou =
          count && notice.kinds?.includes('items') ? await count().catch(() => null) : null
        const enriched: BotChangeScope = {
          ...notice,
          ...(bypassReadInterval ? { bypassReadInterval: true as const } : {}),
          ...(needsYou ? { needsYou } : {})
        }
        this.deps.emit(enriched)
      })
      .catch((error: unknown) => {
        if (this.deps.onError) {
          this.deps.onError(error)
        } else {
          console.warn('[bots] sending a change notice failed', error)
        }
      })
      .finally(() => {
        if (this.sending === sending) {
          this.sending = null
        }
      })
    this.sending = sending
  }

  private send(scope: BotChangeScope): void {
    const count = this.deps.needsYouCounts
    // An unscoped notice re-reads the whole list anyway. A failed count sends the notice bare, and
    // its readers read the list instead.
    const counted = count && scope.kinds?.includes('items') ? count().catch(() => null) : undefined
    if (!counted && !this.sending) {
      this.deps.emit(scope)
      return
    }
    const sending: Promise<void> = (this.sending ?? Promise.resolve())
      .then(() => counted)
      .then((needsYou) => this.deps.emit(needsYou ? { ...scope, needsYou } : scope))
      .catch((error: unknown) => {
        if (this.deps.onError) {
          this.deps.onError(error)
        } else {
          console.warn('[bots] sending a change notice failed', error)
        }
      })
      .finally(() => {
        if (this.sending === sending) {
          this.sending = null
        }
      })
    this.sending = sending
  }

  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.pending = null
    this.pendingScopes = []
  }
}

type AgentPhaseChange = {
  kind: string
  paneKey: string
  workspace: { worktreeId: string } | null
  to?: string
  phase?: string
}

/** Which bot a pane works for, as the host can tell. */
export type BotPaneFacts = {
  /** The bot whose home `worktreeId` is, or whose home a worktree sits under (its agents work for it). */
  botOfWorkspace: (worktreeId: string) => string | null
  /** The bot whose chat, worker or run a pane is. */
  botOfPane: (paneKey: string) => string | null
  /** The bot group room whose member the pane is, by group id; null when it is none's. */
  groupRoomOf: (sessionId: string) => string | null
  /** A Dispatch's worker pane. */
  workerPane: (paneKey: string) => boolean
  /** Reads the chats of bots never read yet; false when one can't be read, so a worker pane may be an
   *  unread bot's. */
  readEveryBot: () => boolean
}

/** The notices one phase change makes: its bot's (a chat's status, a worker's), its group room's.
 *  None for a pane no bot or group shows, such as a chat or terminal agent outside every bot home.
 *  A worker's phase is its worker's state too, so readers of workers (items) re-read for it. */
export function botPhaseChangeScopes(
  change: AgentPhaseChange,
  facts: BotPaneFacts
): BotChangeScope[] {
  const scopes: BotChangeScope[] = []
  const worktreeId = change.workspace?.worktreeId
  const find = (): string | null =>
    (worktreeId ? facts.botOfWorkspace(worktreeId) : null) ?? facts.botOfPane(change.paneKey)
  const worker = facts.workerPane(change.paneKey)
  const kinds: BotChangeKind[] = worker ? ['status', 'workers'] : ['status']
  // A worker no read bot claims may be a never-read bot's: read those once, then look again.
  let botId = find()
  let everyBotRead = true
  if (!botId && worker) {
    everyBotRead = facts.readEveryBot()
    botId = everyBotRead ? find() : null
  }
  if (botId) {
    scopes.push({ botIds: [botId], kinds })
  } else if (!everyBotRead) {
    // It may be an unread bot's worker: every bot's readers hear of it.
    scopes.push({ kinds })
  }
  const tabId = parsePaneKey(change.paneKey)?.tabId
  const sessionId = tabId ? structuredAgentSessionIdOfTab(tabId) : null
  const groupId = sessionId ? facts.groupRoomOf(sessionId) : null
  if (groupId) {
    scopes.push({ kinds: ['groups'], groupIds: [groupId] })
  }
  return scopes
}

/** Rust-backed phase change classification for async host callers; fails explicitly if tavro-rust is missing. */
export function botPhaseChangeScopesViaRust(
  change: AgentPhaseChange,
  facts: BotPaneFacts,
  signal?: AbortSignal
): Promise<{ ignore: boolean; urgent: boolean; scopes: BotChangeScope[] }> {
  const worktreeId = change.workspace?.worktreeId
  let botIdFromWorkspace = worktreeId ? facts.botOfWorkspace(worktreeId) : null
  let botIdFromPane = botIdFromWorkspace ? null : facts.botOfPane(change.paneKey)
  const workerPane = facts.workerPane(change.paneKey)
  let everyBotRead = true
  if (!botIdFromWorkspace && !botIdFromPane && workerPane) {
    everyBotRead = facts.readEveryBot()
    if (everyBotRead) {
      botIdFromWorkspace = worktreeId ? facts.botOfWorkspace(worktreeId) : null
      botIdFromPane = botIdFromWorkspace ? null : facts.botOfPane(change.paneKey)
    }
  }
  const tabId = parsePaneKey(change.paneKey)?.tabId
  const sessionId = tabId ? structuredAgentSessionIdOfTab(tabId) : null
  const groupId = sessionId ? facts.groupRoomOf(sessionId) : null
  return classifyBotPhaseChangeViaRust(
    {
      kind: change.kind,
      to: change.to,
      phase: change.phase,
      botIdFromWorkspace,
      botIdFromPane,
      workerPane,
      everyBotRead,
      groupId
    },
    signal
  )
}

/** A phase change (working, needs you, done) of a pane a bot or group shows; per-tick observations are
 *  not. The detector follows the host's one agent-status store. */
export function followAgentPhasesForBots(
  transitions: { subscribe: (listener: (change: AgentPhaseChange) => void) => () => void },
  notices: Pick<BotChangeNotices, 'changed'>,
  facts: BotPaneFacts & { hasBots: () => boolean }
): () => void {
  return transitions.subscribe((change) => {
    if (change.kind !== 'observed' && facts.hasBots()) {
      const urgent =
        (change.kind === 'moved' &&
          (change.to === 'needs-you' || change.to === 'permission-required')) ||
        (change.kind === 'seeded' &&
          (change.phase === 'needs-you' || change.phase === 'permission-required'))
      for (const scope of botPhaseChangeScopes(change, facts)) {
        notices.changed(urgent ? { ...scope, urgent: true, bypassReadInterval: true } : scope)
      }
    }
  })
}

/** A worker's new worktree, made with its lineage at the point the list hears worktreesChanged, is a
 *  bot's new worker row; a removed one leaves its Activity. Only the bots it concerns hear of it. */
export function followWorktreeLifecycleForBots(
  onWorktreeLifecycle: (listener: (event: { worktreeId: string }) => void) => () => void,
  notices: Pick<BotChangeNotices, 'changed'>,
  scopeOf: (worktreeId: string) => BotChangeScope | null
): () => void {
  return onWorktreeLifecycle((event) => {
    const scope = scopeOf(event.worktreeId)
    if (scope) {
      notices.changed(scope)
    }
  })
}
