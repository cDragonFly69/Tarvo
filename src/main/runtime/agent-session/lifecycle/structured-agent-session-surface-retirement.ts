import type { StructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import type { TavroRuntimeService } from '../../tavro-runtime'
import { structuredAgentSessionTabId } from '../../../../shared/agent-session/view/structured-agent-session-projection'

export type StructuredSessionSurfaceRuntime = Pick<
  TavroRuntimeService,
  | 'currentLocalStructuredSessionPresentation'
  | 'captureStructuredAgentSessionPresentation'
  | 'retireStructuredAgentSessionTabFromSnapshot'
  | 'removeCapturedStructuredSessionSavedTabs'
> & {
  notifyRendererOfStructuredSessionTabClose?: (
    tabId: string,
    worktreeId: string
  ) => void | Promise<void>
}

export type StructuredSessionSurface = {
  tableId: string | null
  presentation?: ReturnType<
    StructuredSessionSurfaceRuntime['captureStructuredAgentSessionPresentation']
  >
}

/** Capture actual presentation independently: a failed SHOW can leave Retry with no table row. */
export function captureStructuredSessionSurface(
  host: StructuredAgentSessionHost,
  sessionId: string,
  runtime?: StructuredSessionSurfaceRuntime
): StructuredSessionSurface | null {
  let tableId: string | null
  try {
    tableId = host.getSessionTabId(sessionId)
  } catch (error) {
    host.deps.logger.warn('reading the closing chat surface failed', {
      scope: 'tab-close-capture',
      sessionId,
      error
    })
    return null
  }
  if (!runtime) {
    return { tableId }
  }
  try {
    return {
      tableId,
      presentation: runtime.captureStructuredAgentSessionPresentation(sessionId)
    }
  } catch (error) {
    host.deps.logger.warn('reading the closing chat presentation failed', {
      scope: 'tab-close-capture',
      sessionId,
      error
    })
    return { tableId }
  }
}

export function structuredSessionSurfaceIsCurrent(
  host: StructuredAgentSessionHost,
  sessionId: string,
  surface: StructuredSessionSurface | null,
  runtime?: StructuredSessionSurfaceRuntime,
  hidden = false
): boolean {
  if (!surface) {
    return false
  }
  try {
    if (host.getSessionTabId(sessionId) !== (hidden ? null : surface.tableId)) {
      return false
    }
    if (!surface.presentation) {
      return true
    }
    if (!runtime) {
      return false
    }
    const raw = runtime.currentLocalStructuredSessionPresentation(sessionId)
    const captured = surface.presentation.raw
    return (
      raw === null ||
      (captured !== null && raw.worktreeId === captured.worktreeId && raw.tabId === captured.tabId)
    )
  } catch {
    return false
  }
}

function readCurrentRawPresentation(
  runtime: StructuredSessionSurfaceRuntime | undefined,
  sessionId: string
): { worktreeId: string; tabId: string } | null {
  if (!runtime) {
    return null
  }
  try {
    return runtime.currentLocalStructuredSessionPresentation(sessionId)
  } catch {
    return null
  }
}

/** Bookkeeping cannot invalidate native proof or reach a surface created after admission.
 *  `background`: the chat keeps working with no tab, so it stays open. */
export async function retireCapturedStructuredSessionSurface(
  host: StructuredAgentSessionHost,
  sessionId: string,
  surface: StructuredSessionSurface | null,
  runtime?: StructuredSessionSurfaceRuntime,
  background = false,
  options?: { notifyRenderer?: boolean }
): Promise<{ committed: boolean; error?: unknown }> {
  const current = (hidden = false) =>
    structuredSessionSurfaceIsCurrent(host, sessionId, surface, runtime, hidden)
  if (!current()) {
    return { committed: false }
  }
  let committed = false
  let failure: unknown
  const obsolete = new Error('Chat tab was replaced')
  try {
    await host.setSessionTabVisibility(sessionId, false, undefined, {
      deferHiddenNotice: true,
      ...(background ? { background } : {}),
      check: () => {
        if (!current()) {
          throw obsolete
        }
      }
    })
    committed = true
  } catch (error) {
    if (error === obsolete || !current()) {
      return { committed: false }
    }
    failure = error
    host.deps.logger.warn('recording a closed chat tab failed', {
      scope: 'tab-close-hide',
      sessionId,
      error
    })
  }
  if (!current(committed)) {
    return { committed: false }
  }
  const presentation = surface?.presentation
  const raw = presentation?.raw ?? readCurrentRawPresentation(runtime, sessionId)
  try {
    if (raw) {
      runtime?.retireStructuredAgentSessionTabFromSnapshot(sessionId, raw.tabId, raw.worktreeId)
    }
    if (committed && current(true)) {
      if (presentation) {
        runtime?.removeCapturedStructuredSessionSavedTabs(sessionId, presentation.saved)
      }
      if (!background && options?.notifyRenderer === true) {
        const tabId = raw?.tabId ?? surface?.tableId ?? structuredAgentSessionTabId(sessionId)
        const worktreeId =
          raw?.worktreeId ?? host.deps.store.getConversation(sessionId)?.location.workspaceId
        if (worktreeId) {
          await runtime?.notifyRendererOfStructuredSessionTabClose?.(tabId, worktreeId)
        }
      }
      host.notifySessionTabHidden?.(sessionId)
    }
  } catch (error) {
    host.deps.logger.warn('cleaning up a closed chat presentation failed', {
      scope: 'tab-close-presentation-cleanup',
      sessionId,
      error
    })
  }
  return { committed, ...(failure === undefined ? {} : { error: failure }) }
}
