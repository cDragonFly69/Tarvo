import { useEffect, useState } from 'react'
import { subscribeCcSwitchSelection } from '@/hooks/use-cc-switch-providers'
import { useAppStore } from '@/store/index'
import {
  isCcSwitchApp,
  type CcSwitchSelection
} from '../../../../../shared/cc-switch/cc-switch-types'
import { isSessionPayAsYouGoSelection } from '../../../../../shared/agent-usage/rate-limits/agent-rate-limit-lookup'

export function useSessionPayAsYouGoRoute(args: {
  agent: string
  sessionId: string
  isLocal: boolean
}): boolean {
  const { agent, sessionId, isLocal } = args
  const agentDefaultEnv = useAppStore((s) => s.settings?.agentDefaultEnv?.[agent])
  const [selection, setSelection] = useState<CcSwitchSelection | null>(null)

  useEffect(() => {
    const api = window.api?.ccSwitch
    if (!isLocal || !sessionId || !isCcSwitchApp(agent) || typeof api?.selection !== 'function') {
      setSelection(null)
      return
    }
    let disposed = false
    void api
      .selection(sessionId)
      .then((next) => {
        if (!disposed) {
          setSelection(next)
        }
      })
      .catch(() => {
        if (!disposed) {
          setSelection(null)
        }
      })
    const unsubscribe = subscribeCcSwitchSelection((updatedSessionId, next) => {
      if (!disposed && updatedSessionId === sessionId) {
        setSelection(next)
      }
    })
    return () => {
      disposed = true
      unsubscribe()
    }
  }, [agent, sessionId, isLocal])

  return isSessionPayAsYouGoSelection({ agent, selection, agentDefaultEnv })
}
