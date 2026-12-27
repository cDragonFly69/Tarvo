import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { openModelRouteChat } from '@/lib/agent-session/launch/open-model-route-chat'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import {
  chatProviderAgents,
  useHostStructuredAgentsVersion
} from '@/runtime/native-chat/agent-catalogs/chat-provider-agents'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../../shared/execution-host/execution-host'
import type { TuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent'

export function NativeChatToolPicker({
  sessionId,
  agent,
  onDone
}: {
  sessionId: string
  agent: string
  onDone: () => void
}) {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const disabled = useAppStore((state) => state.settings?.disabledTuiAgents)
  useHostStructuredAgentsVersion()
  const tools = chatProviderAgents(LOCAL_EXECUTION_HOST_ID, undefined).filter(
    (tool) => !disabled?.includes(tool)
  )
  const choose = async (tool: TuiAgent) => {
    setBusy(true)
    try {
      await openModelRouteChat(sessionId, tool, null)
      onDone()
    } catch (error) {
      console.error('Could not switch chat tool', error)
      toast.error(
        t(
          'sidebar.quickActions.switchFailed',
          'Could not switch tools. Check that the tool and account are available.'
        )
      )
    }
    setBusy(false)
  }
  return (
    <div className="flex shrink-0 items-center justify-between border-b px-3 py-1">
      <span className="text-xs text-muted-foreground">
        {t('sidebar.quickActions.chatTool', 'Chat tool')}
      </span>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" data-chat-tool={agent} disabled={busy}>
            <AgentTypeIcon agentType={agent} size={16} />
            {structuredAgentLabel(agent)}
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {tools.map((tool) => (
            <DropdownMenuItem
              key={tool}
              data-chat-tool-option={tool}
              disabled={busy || agent === tool}
              onSelect={() => void choose(tool)}
            >
              <AgentTypeIcon agentType={tool} size={16} />
              {structuredAgentLabel(tool)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
