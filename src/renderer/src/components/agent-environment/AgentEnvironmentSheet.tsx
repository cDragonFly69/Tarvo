import { useState } from 'react'
import { useAppStore } from '@/store'
import { errorMessage } from '../../../../shared/errors/error-message'
import { useTranslate } from '@/i18n/use-translate'
import { useStructuredAgentSessionHostPlace } from '@/components/native-chat/pane/ownership/use-structured-agent-session-host-label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  AGENT_ENVIRONMENT_AGENTS,
  type AgentEnvironmentAgent
} from '../../../../shared/agent-environment/agent-environment-types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { AgentEnvironmentDialog } from './AgentEnvironmentDialog'
import { useAgentEnvironment } from './use-agent-environment'
import { environmentAgentLabel } from './agent-environment-target'

export function AgentEnvironmentSheet({
  agent,
  target,
  onClose,
  allowAgentSelection = false,
  freshOnOpen = false
}: {
  agent: AgentEnvironmentAgent
  target: RuntimeClientTarget
  onClose: () => void
  allowAgentSelection?: boolean
  freshOnOpen?: boolean
}): React.JSX.Element {
  const [selectedAgent, setSelectedAgent] = useState(agent)
  const [preferenceError, setPreferenceError] = useState<string | null>(null)
  const startupDisabled = useAppStore((s) => s.settings?.agentEnvironmentStartupDisabled === true)
  const t = useTranslate()
  const hostName = useStructuredAgentSessionHostPlace(target)
  const environment = useAgentEnvironment(target, selectedAgent, freshOnOpen)
  const saveStartupPreference = (disabled: boolean): void => {
    setPreferenceError(null)
    void useAppStore
      .getState()
      .updateSettingsOrThrow({ agentEnvironmentStartupDisabled: disabled })
      .catch((error: unknown) => setPreferenceError(errorMessage(error)))
  }
  return (
    <AgentEnvironmentDialog
      agent={selectedAgent}
      hostName={hostName}
      status={environment.status}
      pending={environment.pending}
      error={preferenceError ?? environment.error}
      startupDisabled={startupDisabled}
      onStartupDisabledChange={target.kind === 'local' ? saveStartupPreference : undefined}
      onCheck={environment.check}
      onReload={environment.reload}
      onApply={environment.apply}
      onRestore={environment.restore}
      onOpenSettings={
        environment.settingsAvailable && environment.status.report?.platform === 'darwin'
          ? environment.openSettings
          : undefined
      }
      onClose={onClose}
      agentSelector={
        allowAgentSelection ? (
          <Select
            disabled={environment.pending !== null}
            value={selectedAgent}
            onValueChange={(value: AgentEnvironmentAgent) => setSelectedAgent(value)}
          >
            <SelectTrigger className="h-7 w-28" aria-label={t('agentEnvironment.agent', 'Agent')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AGENT_ENVIRONMENT_AGENTS.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {environmentAgentLabel(kind)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span>
            {t('agentEnvironment.title', '{{agent}} environment check', {
              agent: environmentAgentLabel(selectedAgent)
            })}
          </span>
        )
      }
    />
  )
}
