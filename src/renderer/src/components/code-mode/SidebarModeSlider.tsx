import { Code2, MessagesSquare } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { toggleCodeMode, useCodeMode } from './code-project-session'

/** Two-icon segmented switch between Tavro conversation mode and TCode code mode. */
export function SidebarModeSlider(): React.JSX.Element {
  const t = useTranslate()
  const visible = useCodeMode((state) => state.visible)
  const openingFolder = useCodeMode((state) => state.openingFolder)
  const conversationLabel = t('codeMode.conversationMode', 'Tavro conversation mode')
  const codeLabel = t('codeMode.codeMode', 'TCode code mode')
  // Both halves funnel through the existing toggle/guard logic so shortcuts and persistence stay identical.
  const selectMode = (code: boolean): void => {
    if (code !== visible) {
      toggleCodeMode()
    }
  }
  return (
    <div
      role="group"
      data-code-mode-toggle=""
      data-code-mode-slider=""
      data-code-mode-active={visible ? 'code' : 'conversation'}
      aria-label={t('codeMode.switcher', 'Switch Tavro / TCode mode')}
      aria-disabled={openingFolder || undefined}
      className="relative ml-1 inline-flex [-webkit-app-region:no-drag] h-6 w-[60px] shrink-0 items-center rounded-lg bg-[rgba(128,128,128,0.11)] p-0.5 dark:bg-white/[0.07]"
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-0.5 left-0.5 h-5 w-7 rounded-md bg-white shadow-xs transition-transform duration-200 ease-out motion-reduce:transition-none dark:bg-[#2c2c30]',
          visible ? 'translate-x-7' : 'translate-x-0'
        )}
      />
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-code-mode-option="conversation"
            aria-pressed={!visible}
            aria-label={conversationLabel}
            disabled={openingFolder}
            onClick={() => selectMode(false)}
            className={cn(
              'relative z-10 flex h-5 w-7 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
              visible ? 'text-muted-foreground hover:text-foreground' : 'text-foreground'
            )}
          >
            <MessagesSquare className="size-[13px]" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {conversationLabel}
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-code-mode-option="code"
            aria-pressed={visible}
            aria-label={codeLabel}
            disabled={openingFolder}
            onClick={() => selectMode(true)}
            className={cn(
              'relative z-10 flex h-5 w-7 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
              visible ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Code2 className="size-[13px]" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {codeLabel}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}
