import { Play } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { HostedTerminalQuickCommand } from '@/lib/terminal/quick-commands/use-terminal-quick-command-hosts'
import {
  getTerminalQuickCommandBody,
  isTerminalAgentQuickCommand
} from '../../../../../shared/terminal/quick-commands/terminal-quick-commands'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'

export function RecentQuickCommandButton({
  mostRecent,
  innerButtonBase,
  runAndClose
}: {
  mostRecent: HostedTerminalQuickCommand | null
  innerButtonBase: string
  runAndClose: (command: HostedTerminalQuickCommand) => void
}) {
  const t = useTranslate()
  const runLabel = t(
    'auto.components.tab.bar.TabBarQuickCommandsButton.85482c57bc',
    'Run quick command'
  )

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => mostRecent && runAndClose(mostRecent)}
          disabled={!mostRecent}
          className={cn(innerButtonBase, 'gap-1.5 rounded-l-md rounded-r-none px-1.5')}
          aria-label={
            mostRecent
              ? t(
                  'auto.components.tab.bar.TabBarQuickCommandsButton.b775303755',
                  'Run quick command: {{value0}}',
                  { value0: mostRecent.command.label }
                )
              : runLabel
          }
        >
          <Play className="size-3 shrink-0" fill="currentColor" strokeWidth={0} />
          {/* Why: keyed to the strip's width, not focus, so narrow split groups stay icon-only without reflowing. */}
          <span className="max-w-[160px] truncate text-[12px] font-medium @max-[480px]/tab-strip:hidden">
            {mostRecent?.command.label ??
              t('auto.components.tab.bar.TabBarQuickCommandsButton.7b1c9d6ae1', 'Run')}
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {mostRecent
          ? isTerminalAgentQuickCommand(mostRecent.command)
            ? t(
                'auto.components.tab.bar.TabBarQuickCommandsButton.77ac113df0',
                'Start {{value0}}: {{value1}}',
                {
                  value0: getAgentLabel(mostRecent.command.agent),
                  value1: getTerminalQuickCommandBody(mostRecent.command)
                }
              )
            : t('auto.components.tab.bar.TabBarQuickCommandsButton.37e1bb90ce', 'Run: {{value0}}', {
                value0: getTerminalQuickCommandBody(mostRecent.command)
              })
          : runLabel}
      </TooltipContent>
    </Tooltip>
  )
}
