import { useMemo, useState } from 'react'
import { ScanLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { AgentDetectionTarget } from '@/lib/agent-session/launch/inventory/useDetectedAgents'
import {
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { AgentEnvironmentAgent } from '../../../../shared/agent-environment/agent-environment-types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { AgentEnvironmentSheet } from './AgentEnvironmentSheet'
import { environmentTargetForDetection, isEnvironmentAgent } from './agent-environment-target'

function AgentEnvironmentButton({
  agent,
  target,
  chat = false
}: {
  agent: AgentEnvironmentAgent
  target: RuntimeClientTarget
  chat?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const label = t('agentEnvironment.open', 'Environment check')
  const button = (
    <Button
      type="button"
      variant={chat ? 'chat-tool-inset' : 'outline'}
      size={chat ? 'icon-sm' : 'xs'}
      aria-label={label}
      data-chat-environment-button={chat ? '' : undefined}
      onClick={(event) => {
        event.stopPropagation()
        setOpen(true)
      }}
    >
      <ScanLine className="size-4" />
      {chat ? null : label}
    </Button>
  )
  return (
    <>
      {chat ? (
        <Tooltip>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            {label}
          </TooltipContent>
        </Tooltip>
      ) : (
        button
      )}
      {open ? (
        <AgentEnvironmentSheet agent={agent} target={target} onClose={() => setOpen(false)} />
      ) : null}
    </>
  )
}

type ChatEnvironment = { tabId: string; worktreeId: string; sessionId: string; agent?: string }

function useChatEnvironmentTarget({ tabId, worktreeId, sessionId }: ChatEnvironment) {
  const owner = useAppStore((state) => {
    const tab = state.unifiedTabsByWorktree[worktreeId]?.find(
      (entry) => entry.id === tabId && entry.entityId === sessionId
    )
    return tab ? structuredAgentSessionOwnerForTab(state, tab) : null
  })
  const target = useMemo(() => structuredAgentSessionTargetForHost(owner), [owner])
  return { owner, target }
}

/** The environment check as a menu row, with the sheet it opens. */
export function useNativeChatEnvironmentCheck(chat: ChatEnvironment) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const { target } = useChatEnvironmentTarget(chat)
  const { agent } = chat
  if (!target || !isEnvironmentAgent(agent)) {
    return { action: null, sheet: null }
  }
  return {
    action: {
      id: 'environment',
      label: t('agentEnvironment.open', 'Environment check'),
      Icon: ScanLine,
      run: () => setOpen(true)
    },
    sheet: open ? (
      <AgentEnvironmentSheet agent={agent} target={target} onClose={() => setOpen(false)} />
    ) : null
  }
}

export function NativeChatEnvironmentButton(chat: ChatEnvironment): React.JSX.Element | null {
  const { owner, target } = useChatEnvironmentTarget(chat)
  const { agent } = chat
  return target && isEnvironmentAgent(agent) ? (
    <AgentEnvironmentButton key={`${owner}:${agent}`} agent={agent} target={target} chat />
  ) : null
}

export function AgentSettingsEnvironmentButton({
  detectionTarget,
  agent
}: {
  detectionTarget: AgentDetectionTarget
  agent: string
}): React.JSX.Element | null {
  const target = environmentTargetForDetection(detectionTarget)
  const kind = target?.kind
  const environmentId = target?.kind === 'environment' ? target.environmentId : undefined
  const stableTarget = useMemo<RuntimeClientTarget | null>(
    () =>
      kind === 'local'
        ? { kind: 'local' }
        : environmentId === undefined
          ? null
          : { kind: 'environment', environmentId },
    [environmentId, kind]
  )
  return stableTarget && isEnvironmentAgent(agent) ? (
    <AgentEnvironmentButton
      key={`${kind}:${environmentId}:${agent}`}
      agent={agent}
      target={stableTarget}
    />
  ) : null
}
