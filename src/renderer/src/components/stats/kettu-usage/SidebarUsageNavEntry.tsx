import React from 'react'
import { ChartLine } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'

export function SidebarUsageNavEntry({
  onOpenUsage
}: {
  onOpenUsage?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const active = useAppStore((s) => s.activeView === 'usage')
  const openUsagePage = useAppStore((s) => s.openUsagePage)
  const label = t('sidebar.nav.usage', 'Usage')

  const handleClick = (): void => {
    openUsagePage()
    onOpenUsage?.()
  }

  return (
    <button
      type="button"
      data-sidebar-usage-entry=""
      aria-current={active ? 'page' : undefined}
      aria-label={label}
      onClick={handleClick}
      className={cn(
        'flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring',
        active
          ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
          : 'text-worktree-sidebar-foreground/85 hover:bg-worktree-sidebar-foreground/[0.06] hover:text-worktree-sidebar-foreground'
      )}
    >
      <ChartLine
        className={cn(
          'size-4 shrink-0',
          active ? 'text-worktree-sidebar-accent-foreground' : 'text-worktree-sidebar-foreground/70'
        )}
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  )
}
