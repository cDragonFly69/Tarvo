import { useMemo } from 'react'
import { useAppStore } from '@/store/index'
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

type AgentStatusMap = ReturnType<typeof useAppStore.getState>['agentStatusByPaneKey']

let lastActiveKey: { map: AgentStatusMap; epoch: number; now: number; key: string } | null = null

/** A primitive key, cached so unrelated store updates never rescan the fleet. */
function readActiveQuotaProviderKey(map: AgentStatusMap, epoch: number, now: number): string {
  if (lastActiveKey?.map !== map || lastActiveKey.epoch !== epoch || lastActiveKey.now !== now) {
    const key = [...collectActiveQuotaProviders(map, now)].sort().join(',')
    lastActiveKey = { map, epoch, now, key }
  }
  return lastActiveKey.key
}

export function useActiveQuotaProviders(
  nowOverride?: number
): ReadonlySet<ProviderRateLimits['provider']> {
  const clockNow = useNow(60_000, nowOverride === undefined)
  const effectiveNow = nowOverride ?? clockNow
  const activeKey = useAppStore((s) =>
    readActiveQuotaProviderKey(s.agentStatusByPaneKey, s.agentStatusEpoch, effectiveNow)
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
