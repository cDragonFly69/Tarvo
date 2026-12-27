import { useCallback, useEffect, useRef } from 'react'
import { subscribeCcSwitchSelection } from '@/hooks/use-cc-switch-providers'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import {
  isCcSwitchEffort,
  isCcSwitchModelId,
  isCcSwitchRoute,
  type CcSwitchRoute
} from '../../../../../shared/cc-switch/cc-switch-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'

type ChatSelection = {
  agent: TuiAgent
  model?: string
  effort?: string
  route?: CcSwitchRoute
}

const storageKey = (host: string) => `tavro:recent-chat-selection:${host}`

export function recentChatSelection(host: string = LOCAL_EXECUTION_HOST_ID): ChatSelection | null {
  const saved = window.localStorage.getItem(storageKey(host))
  if (!saved) {
    return null
  }
  let value: unknown
  try {
    value = JSON.parse(saved)
  } catch (error) {
    console.warn('Invalid saved chat selection', error)
    return null
  }
  if (
    !value ||
    typeof value !== 'object' ||
    !('agent' in value) ||
    typeof value.agent !== 'string' ||
    !isTuiAgent(value.agent)
  ) {
    return null
  }
  const { agent } = value
  if ('route' in value) {
    if (
      host !== LOCAL_EXECUTION_HOST_ID ||
      !isCcSwitchRoute(value.route) ||
      value.route.app !== agent
    ) {
      return null
    }
    const { model, effort } = value.route
    return { agent, route: value.route, model, effort }
  }
  return {
    agent,
    ...('model' in value && isCcSwitchModelId(value.model) ? { model: value.model } : {}),
    ...('effort' in value && isCcSwitchEffort(value.effort) ? { effort: value.effort } : {})
  }
}

export function rememberChatSelection(
  selection: ChatSelection,
  host: string = LOCAL_EXECUTION_HOST_ID
): void {
  window.localStorage.setItem(storageKey(host), JSON.stringify(selection))
}

/** A send in an older chat makes that chat's route current without another account lookup. */
export function useSubmittedChatSelection(sessionId: string, agent: string, host: string) {
  const source = useRef<CcSwitchRoute | null>(null)
  useEffect(() => {
    source.current = null
    if (host !== LOCAL_EXECUTION_HOST_ID) {
      return
    }
    return subscribeCcSwitchSelection((id, selection) => {
      if (id === sessionId) {
        source.current = selection.route
      }
    })
  }, [host, sessionId])
  return useCallback(
    (options: Readonly<Record<string, string>> | undefined) => {
      if (!isTuiAgent(agent)) {
        return
      }
      const route = source.current?.app === agent ? source.current : undefined
      rememberChatSelection(
        {
          agent,
          route,
          model: route?.model ?? options?.model,
          effort: route ? route.effort : options?.effort
        },
        host
      )
    },
    [agent, host]
  )
}

export function chatLaunchSelection(agent: TuiAgent, host: string = LOCAL_EXECUTION_HOST_ID) {
  const recent = recentChatSelection(host)
  if (recent?.agent !== agent) {
    return {}
  }
  const { model, effort, route } = recent
  return {
    ...(model ? { launchOptions: { model, ...(effort ? { effort } : {}) } } : {}),
    ...(route ? { ccSwitchRoute: route } : {})
  }
}
