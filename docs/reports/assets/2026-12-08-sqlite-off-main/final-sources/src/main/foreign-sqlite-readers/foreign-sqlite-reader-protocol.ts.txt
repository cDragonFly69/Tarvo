// Keep this Electron-free so both worker and main-process clients can import it.

import type {
  CcSwitchApp,
  CcSwitchModelCatalogRequest,
  CcSwitchRoute,
  CcSwitchRouteBinding
} from '../../shared/cc-switch/cc-switch-types'
import type { OpenCodeSessionCursor } from './opencode-binder-sessions-result'
import type { OpenCodePromptFailureQuery } from './opencode-prompt-failure-result'

type CursorProfileRequest = {
  id: number
  kind: 'cursorProfile'
  dbPath: string
}

type OpenCodeBinderSessionsRequest = {
  id: number
  kind: 'openCodeBinderSessions'
  dbPath: string
  cursor: OpenCodeSessionCursor
}

type OpenCodePromptFailureRequest = OpenCodePromptFailureQuery & {
  id: number
  kind: 'openCodePromptFailure'
}

export type ForeignSqliteReaderRequest =
  | CursorProfileRequest
  | OpenCodeBinderSessionsRequest
  | OpenCodePromptFailureRequest

export type ForeignSqliteReaderKind = ForeignSqliteReaderRequest['kind']

// Route binding has a strict client rather than the other readers' unavailable-result fallback.
export type CcSwitchRouteBindingRequest = {
  id: number
  kind: 'ccSwitchRouteBinding'
  route: CcSwitchRoute
  dbPath?: string
}

export type CcSwitchModelCatalogSourceRequest = {
  id: number
  kind: 'ccSwitchModelCatalogSource'
  source: Pick<CcSwitchModelCatalogRequest, 'app' | 'providerId'>
  dbPath?: string
}

export type CcSwitchReaderRequest =
  | CcSwitchRouteBindingRequest
  | CcSwitchModelCatalogSourceRequest
  | {
      id: number
      kind: 'ccSwitchProviders'
      app: CcSwitchApp
      scope: 'shared' | 'client'
      dbPath?: string
    }
  | { id: number; kind: 'ccSwitchProvider'; route: CcSwitchRoute; dbPath?: string }
  | { id: number; kind: 'ccSwitchSelection'; route: CcSwitchRoute; dbPath?: string }
  | { id: number; kind: 'ccSwitchBoundRoute'; binding: CcSwitchRouteBinding; dbPath?: string }

export type ForeignSqliteReaderResponse =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: string }
