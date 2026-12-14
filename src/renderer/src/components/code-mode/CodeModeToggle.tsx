import { CodeXml, PanelsTopLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { toggleCodeMode, useCodeMode } from './code-project-session'

export function CodeModeToggle(): React.JSX.Element {
  const t = useTranslate()
  const visible = useCodeMode((state) => state.visible)
  const openingFolder = useCodeMode((state) => state.openingFolder)
  const Icon = visible ? PanelsTopLeft : CodeXml
  return (
    <Button
      variant="ghost"
      size="sm"
      className="mx-0.5 h-6.5 min-w-0 shrink gap-1 whitespace-nowrap rounded-lg border border-transparent bg-foreground/[0.045] px-1.5 text-[11px] font-medium text-foreground/90 transition-colors hover:border-border/70 hover:bg-foreground/[0.08] hover:text-foreground aria-pressed:border-border/80 aria-pressed:bg-background aria-pressed:shadow-xs dark:bg-foreground/[0.06] dark:hover:bg-foreground/[0.11] dark:aria-pressed:bg-card pointer-coarse:h-10"
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      data-code-mode-toggle=""
      aria-pressed={visible}
      disabled={openingFolder}
      onClick={toggleCodeMode}
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate">
        {visible ? t('codeMode.collaboration', 'Tavro mode') : t('codeMode.title', 'Code mode')}
      </span>
    </Button>
  )
}
