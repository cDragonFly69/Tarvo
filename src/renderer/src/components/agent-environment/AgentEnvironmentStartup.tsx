import { useState } from 'react'
import { useAppStore } from '@/store'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { AgentEnvironmentSheet } from './AgentEnvironmentSheet'

const LOCAL_TARGET: RuntimeClientTarget = { kind: 'local' }

function StartupCheck({
  disabled,
  blocked
}: {
  disabled: boolean
  blocked: boolean
}): React.JSX.Element | null {
  const [enabledAtStartup] = useState(!disabled)
  const [dismissed, setDismissed] = useState(false)
  if (!enabledAtStartup || dismissed || blocked) {
    return null
  }
  return (
    <AgentEnvironmentSheet
      agent="claude"
      target={LOCAL_TARGET}
      allowAgentSelection
      freshOnOpen
      onClose={() => setDismissed(true)}
    />
  )
}

export function AgentEnvironmentStartup({ ready }: { ready: boolean }): React.JSX.Element | null {
  const settings = useAppStore((s) => s.settings)
  const persistedUIReady = useAppStore((s) => s.persistedUIReady)
  const activeModal = useAppStore((s) => s.activeModal)
  if (!ready || !persistedUIReady || !settings || isWebClientLocation()) {
    return null
  }
  return (
    <StartupCheck
      disabled={settings.agentEnvironmentStartupDisabled === true}
      blocked={Boolean(activeModal)}
    />
  )
}
