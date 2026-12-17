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

const USAGE_HISTORY_PAGES = 6

async function readSubsessionTokenUsage(
  target: RuntimeClientTarget,
  sessionId: string
): Promise<SubsessionUsageSummary | null> {
  const usages: AgentSessionTokenUsage[] = []
  const seen = new Set<string>()
  let cursor:
    | NonNullable<Extract<AgentSessionHistoryResult, { ok: true }>['page']['window']['oldest']>
    | undefined
  let direction: 'tail' | 'before' = 'tail'
  for (let page = 0; page < USAGE_HISTORY_PAGES; page += 1) {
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
    if (!history.hasOlder || !oldest) {
      break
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
    let cancelled = false
    setUsage(null)
    void readSubsessionTokenUsage(target, sessionId)
      .then((next) => {
        if (!cancelled) {
          setUsage(next)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUsage(null)
        }
      })
    return () => {
      cancelled = true
    }
  }, [enabled, sessionId, target])
  return usage
}
