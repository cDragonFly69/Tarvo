import React from 'react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { cn } from '@/lib/class-names'
import { formatAgentTypeLabel } from '../../../../shared/agent-status/presentation/agent-type-label'
import { agentTypeToIconAgent } from '../../../../shared/agent-status/presentation/agent-type-icon-agent'

const AGENT_ICON_ALIASES: Record<string, { agent: string; label: string }> = {
  deepseek: { agent: 'dsh', label: 'DeepSeek' }
}

/** A bot's configured driver as a small transparent brand mark, right after its name. */
export function BotProviderBrandIcon({
  agent,
  className
}: {
  agent: string | null | undefined
  className?: string
}): React.JSX.Element | null {
  const alias = agent ? AGENT_ICON_ALIASES[agent] : undefined
  const iconAgent = agentTypeToIconAgent(alias?.agent ?? agent)
  if (!iconAgent) {
    return null
  }
  const label = alias?.label ?? formatAgentTypeLabel(iconAgent)
  return (
    <span
      data-sidebar-bot-provider-icon={iconAgent}
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-3.5 shrink-0 items-center justify-center bg-transparent',
        className
      )}
    >
      <AgentIcon agent={iconAgent} size={14} className="block size-3.5" />
    </span>
  )
}
