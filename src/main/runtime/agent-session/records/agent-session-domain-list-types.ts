export const AGENT_SESSION_DOMAIN_LIST_DEFAULT_LIMIT = 100
export const AGENT_SESSION_DOMAIN_LIST_MAX_LIMIT = 500
export const AGENT_SESSION_DOMAIN_LIST_MAX_RECORD_JSON_BYTES = 1024 * 1024
export const AGENT_SESSION_DOMAIN_LIST_MAX_TAB_ROWS = 2_000
export const AGENT_SESSION_DOMAIN_LIST_MAX_BACKGROUND_IDS = 1_000
export const AGENT_SESSION_DOMAIN_LIST_MAX_BACKGROUND_BYTES = 128 * 1024
export const AGENT_SESSION_DOMAIN_LIST_MAX_CURSOR_BYTES = 64

export type AgentSessionDomainListStatus =
  | 'idle'
  | 'working'
  | 'done'
  | 'failed'
  | 'interrupted'
  | 'unconfirmed'
  | 'unreadable'

export type AgentSessionDomainListLastTurn = {
  state: 'open' | 'settled'
  outcome?: string
  at: number
  prompt?: string
  reply?: string
}

export type AgentSessionDomainListLocation = {
  executionHostId: string
  wslDistro: string | null
  workspaceId: string
  workspaceKind: string
}

export type AgentSessionDomainListRow = {
  sessionId: string
  readable: boolean
  unreadableReason?: string
  provider?: string
  conversationName?: string
  conversationNameSource?: 'user'
  location?: AgentSessionDomainListLocation
  createdAt: number
  updatedAt: number
  lastTurn?: AgentSessionDomainListLastTurn
  sleptAt?: number
  neverStarted: boolean
  forkedFromSessionId?: string
  forkedFromPlainName?: true
  tabId?: string
  tabPosition?: number
  background: boolean
  status: AgentSessionDomainListStatus
  unread: boolean
}

export type AgentSessionDomainListAggregate = {
  total: number
  readable: number
  unreadable: number
  unread: number
  statusCounts: Record<Exclude<AgentSessionDomainListStatus, 'unreadable'> | 'unreadable', number>
}

export type AgentSessionDomainListRequest = {
  id?: number
  op?: 'list' | 'changes'
  limit?: number
  cursor?: string
  /** Ask `changes` to report rows removed since the previous resident baseline. */
  withRemoved?: boolean
}

export type AgentSessionDomainListSuccess = {
  id?: number
  ok: true
  sessions: AgentSessionDomainListRow[]
  aggregate: AgentSessionDomainListAggregate
  nextCursor: string | null
  hasMore: boolean
  limit: number
  scannedRows: number
  removedSessionIds?: string[]
  resyncRequired?: boolean
  /** Changes cursor computed across the list pages read so far (including the final page). */
  changesCursor?: string
}

export type AgentSessionDomainListResponse =
  | AgentSessionDomainListSuccess
  | { id?: number; ok: false; error: string }
