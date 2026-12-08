import { bindCcSwitchCliRoute } from '../cc-switch/cc-switch-session-route'
import { resolveCcSwitchProvider } from '../cc-switch/cc-switch-provider'
import type {
  CcSwitchReaderRequest,
  ForeignSqliteReaderRequest,
  ForeignSqliteReaderResponse
} from './foreign-sqlite-reader-protocol'
import { readCursorProfile } from './readers/cursor-profile'
import { readOpenCodeBinderSessions } from './readers/opencode-binder-sessions'
import { readOpenCodePromptFailure } from './readers/opencode-prompt-failure'

/** Structured-clone requests may carry unknown kinds despite the static type. */
export function handleForeignSqliteReaderRequest(
  request: ForeignSqliteReaderRequest | CcSwitchReaderRequest
): ForeignSqliteReaderResponse {
  // Destructuring here preserves request narrowing through kind and exhaustiveness at never.
  const { id, kind } = request
  try {
    switch (kind) {
      case 'cursorProfile':
        return { id, ok: true, value: readCursorProfile(request.dbPath) }
      case 'openCodeBinderSessions':
        return { id, ok: true, value: readOpenCodeBinderSessions(request.dbPath, request.cursor) }
      case 'openCodePromptFailure':
        return { id, ok: true, value: readOpenCodePromptFailure(request) }
      case 'ccSwitchRouteBinding':
        return { id, ok: true, value: bindCcSwitchCliRoute(request.route, request.dbPath) }
      case 'ccSwitchModelCatalogSource': {
        const { app, protocol, baseURL, key, bearer, customHeaders, identity } =
          resolveCcSwitchProvider({ ...request.source, model: 'catalog' }, request.dbPath)
        return {
          id,
          ok: true,
          value: {
            app,
            protocol,
            baseURL,
            key,
            bearer,
            ...(customHeaders ? { customHeaders } : {}),
            identity
          }
        }
      }
    }
    return unknownKind(id, kind)
  } catch (err) {
    return { id, ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

// never makes new unhandled request kinds a compile error.
function unknownKind(id: number, kind: never): ForeignSqliteReaderResponse {
  return { id, ok: false, error: `Unknown foreign SQLite reader kind: ${String(kind)}` }
}
