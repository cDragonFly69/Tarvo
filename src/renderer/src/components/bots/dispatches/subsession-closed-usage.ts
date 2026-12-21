import { useEffect, useState } from 'react'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { isRootAgentJournalItem } from '../../../../../shared/agent-session/journal/agent-session-journal-producer'
import {
  AGENT_SESSION_HISTORY_MAX_LIMIT,
  type AgentSessionHistoryResult
} from '../../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionTokenUsage } from '../../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import {
  summarizeSubsessionTokenUsage,
  type SubsessionUsageSummary
} from './subsession-closed-model'

async function readSubsessionTokenUsage(
  target: RuntimeClientTarget,
  sessionId: string,
  signal: AbortSignal
): Promise<SubsessionUsageSummary | null> {
  const usages: AgentSessionTokenUsage[] = []
  const seen = new Set<string>()
  let cursor:
    | NonNullable<Extract<AgentSessionHistoryResult, { ok: true }>['page']['window']['oldest']>
    | undefined
  let direction: 'tail' | 'before' = 'tail'
  while (!signal.aborted) {
    const result = await callStructuredAgentSession<AgentSessionHistoryResult>(
      target,
      'agentSession.history',
      {
        sessionId,
        direction,
        ...(direction === 'before' && cursor ? { cursor } : {}),
        limit: AGENT_SESSION_HISTORY_MAX_LIMIT
      }
    )
    const history = result.page
    for (const item of history.items) {
      if (!isRootAgentJournalItem(item)) {
        continue
      }
      if (item.body.kind !== 'turn' || !item.body.tokenUsage || seen.has(item.itemId)) {
        continue
      }
      seen.add(item.itemId)
      usages.push(item.body.tokenUsage.tokens)
    }
    const oldest = history.window?.oldest ?? null
    if (!history.hasOlder) {
      break
    }
    if (
      !oldest ||
      (cursor && (cursor.epoch !== oldest.epoch || oldest.sequence >= cursor.sequence))
    ) {
      console.warn('Incomplete subsession usage history')
      return null
    }
    cursor = oldest
    direction = 'before'
  }
  return summarizeSubsessionTokenUsage(usages)
}

export function useSubsessionClosedUsage(
  sessionId: string | null,
  target: RuntimeClientTarget,
  enabled: boolean
): SubsessionUsageSummary | null {
  const [usage, setUsage] = useState<SubsessionUsageSummary | null>(null)
  useEffect(() => {
    if (!enabled || !sessionId) {
      setUsage(null)
      return
    }
    const controller = new AbortController()
    setUsage(null)
    void readSubsessionTokenUsage(target, sessionId, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) {
          setUsage(next)
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.warn('Could not read subsession usage', error)
          setUsage(null)
        }
      })
    return () => {
      controller.abort()
    }
  }, [enabled, sessionId, target])
  return usage
}
