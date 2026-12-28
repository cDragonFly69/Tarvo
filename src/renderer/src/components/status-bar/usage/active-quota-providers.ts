import { useMemo } from 'react'
import { useAppStore } from '@/store/index'
import { recomputeOn } from '@/lib/recompute-on'
import { useNow } from '@/lib/window-activity/use-now'
import { isAgentStatusFresh } from '../../../../../shared/agent-status/contracts/agent-status-freshness'
import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { agentToRateLimitProvider } from '../../../../../shared/agent-usage/rate-limits/agent-rate-limit-lookup'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

export const EMPTY_ACTIVE_QUOTA_PROVIDERS: ReadonlySet<ProviderRateLimits['provider']> = new Set()

export function collectActiveQuotaProviders(
  statuses: ReadonlyMap<string, AgentStatusEntry> | null | undefined,
  now: number = Date.now()
): ReadonlySet<ProviderRateLimits['provider']> {
  if (!statuses || statuses.size === 0) {
    return EMPTY_ACTIVE_QUOTA_PROVIDERS
  }
  let active: Set<ProviderRateLimits['provider']> | null = null
  const addAgent = (agent: string | null | undefined): void => {
    const provider = agentToRateLimitProvider(agent)
    if (!provider) {
      return
    }
    if (!active) {
      active = new Set()
    }
    active.add(provider)
  }

  for (const entry of statuses.values()) {
    if (!isAgentStatusFresh(entry, now)) {
      continue
    }
    if (entry.state === 'working') {
      addAgent(entry.agentType)
    }
    if (entry.children?.length) {
      for (const child of entry.children) {
        if (child.state === 'working') {
          addAgent(child.agentType ?? entry.agentType)
        }
      }
    } else if (entry.subagents?.length) {
      for (const subagent of entry.subagents) {
        if (subagent.state === 'working') {
          addAgent(subagent.agentType ?? entry.agentType)
        }
      }
    }
  }
  return active ?? EMPTY_ACTIVE_QUOTA_PROVIDERS
}

export function useActiveQuotaProviders(
  nowOverride?: number
): ReadonlySet<ProviderRateLimits['provider']> {
  const clockNow = useNow(60_000, nowOverride === undefined)
  const effectiveNow = nowOverride ?? clockNow
  const agentStatusByPaneKey = useAppStore((s) => s.agentStatusByPaneKey)
  const agentStatusEpoch = useAppStore((s) => s.agentStatusEpoch)
  // Serialize to a sorted primitive key so identical active sets reuse the exact same Set reference across epoch/clock ticks.
  const activeKey = useMemo(
    () =>
      recomputeOn([agentStatusEpoch], () => {
        const next = collectActiveQuotaProviders(agentStatusByPaneKey, effectiveNow)
        if (next.size === 0) {
          return ''
        }
        return [...next].sort().join(',')
      }),
    [agentStatusByPaneKey, agentStatusEpoch, effectiveNow]
  )
  return useMemo(() => {
    if (!activeKey) {
      return EMPTY_ACTIVE_QUOTA_PROVIDERS
    }
    const providers = new Set<ProviderRateLimits['provider']>()
    for (const key of activeKey.split(',')) {
      const provider = agentToRateLimitProvider(key)
      if (provider) {
        providers.add(provider)
      }
    }
    return providers.size > 0 ? providers : EMPTY_ACTIVE_QUOTA_PROVIDERS
  }, [activeKey])
}
