import type React from 'react'
import tavroNavIcon from '@/assets/tavro-nav.svg'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

/** Fixed leftmost brand button: 36x36 target with centered 24x24 (or compact 20x20) Tavro-nav SVG and no extra clip. */
export function TavroNavBrandButton({
  compact = false,
  className
}: {
  compact?: boolean
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('tray.openTavro', 'Open Tavro')
  const iconSize = compact ? 20 : 24
  const handleActivate = (): void => {
    window.api?.ui?.focusMainWindow?.()
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-tavro-nav-brand-button=""
          aria-label={label}
          title={label}
          onClick={handleActivate}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-worktree-sidebar-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring',
            compact ? 'size-7' : 'size-9',
            className
          )}
        >
          <img
            src={tavroNavIcon}
            width={iconSize}
            height={iconSize}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="shrink-0 object-contain"
          />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
