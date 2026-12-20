import React from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { SidebarActivityFocusMode } from '../listing/sidebar-activity-focus-filter'

export function SidebarActivityFilterEmptyState({
  mode = 'active',
  onShowAll
}: {
  mode?: SidebarActivityFocusMode
  onShowAll: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const message =
    mode === 'unread'
      ? t('sidebar.activityFilter.emptyUnread', 'No unread conversations right now')
      : t('sidebar.activityFilter.emptyActive', 'No active or pending tasks right now')
  return (
    <div
      data-sidebar-activity-filter-empty=""
      className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-8 text-center"
    >
      <p className="text-xs text-muted-foreground">{message}</p>
      <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={onShowAll}>
        {t('sidebar.activityFilter.showAll', 'Show all projects')}
      </Button>
    </div>
  )
}

export const SidebarActivityFilterBar = React.memo(function SidebarActivityFilterBar({
  mode,
  unreadCount = 0,
  activeCount,
  onModeChange
}: {
  mode: SidebarActivityFocusMode
  unreadCount?: number
  activeCount: number
  onModeChange: (mode: SidebarActivityFocusMode) => void
}): React.JSX.Element {
  const t = useTranslate()
  const thumbTranslate =
    mode === 'unread'
      ? 'translate-x-full'
      : mode === 'active'
        ? 'translate-x-[200%]'
        : 'translate-x-0'

  return (
    <div data-sidebar-activity-filter-bar="" className="shrink-0 px-2 pt-0.5 pb-1">
      <div
        role="tablist"
        aria-label={t('sidebar.activityFilter.ariaLabel', 'Sidebar task filter')}
        className="relative grid grid-cols-3 rounded-lg bg-worktree-sidebar-foreground/5 p-0.5 text-xs"
      >
        <div
          aria-hidden="true"
          data-sidebar-activity-filter-thumb=""
          className={cn(
            'pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(33.333%-1.5px)] rounded-md border border-border/40 bg-card dark:bg-worktree-sidebar-accent shadow-2xs transition-transform duration-200 ease-out motion-reduce:transition-none',
            thumbTranslate
          )}
        />
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'all'}
          data-sidebar-filter-tab="all"
          className={cn(
            'relative z-10 min-w-0 cursor-pointer truncate rounded-md px-1 py-1 text-center font-medium transition-colors',
            mode === 'all'
              ? 'text-worktree-sidebar-foreground'
              : 'text-muted-foreground hover:text-worktree-sidebar-foreground'
          )}
          onClick={() => onModeChange('all')}
        >
          {t('sidebar.activityFilter.all', 'All')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'unread'}
          data-sidebar-filter-tab="unread"
          className={cn(
            'relative z-10 inline-flex min-w-0 cursor-pointer items-center justify-center gap-1 rounded-md px-1 py-1 text-center font-medium transition-colors',
            mode === 'unread'
              ? 'text-worktree-sidebar-foreground'
              : 'text-muted-foreground hover:text-worktree-sidebar-foreground'
          )}
          onClick={() => onModeChange('unread')}
        >
          <span className="truncate">{t('sidebar.activityFilter.unread', 'Unread')}</span>
          {unreadCount > 0 ? (
            <span
              data-sidebar-filter-unread-count=""
              className="shrink-0 text-2xs tabular-nums text-muted-foreground"
            >
              {unreadCount}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'active'}
          data-sidebar-filter-tab="active"
          className={cn(
            'relative z-10 inline-flex min-w-0 cursor-pointer items-center justify-center gap-1 rounded-md px-1 py-1 text-center font-medium transition-colors',
            mode === 'active'
              ? 'text-worktree-sidebar-foreground'
              : 'text-muted-foreground hover:text-worktree-sidebar-foreground'
          )}
          onClick={() => onModeChange('active')}
        >
          <span className="truncate">{t('sidebar.activityFilter.active', 'Active')}</span>
          {activeCount > 0 ? (
            <span
              data-sidebar-filter-count=""
              className="shrink-0 text-2xs tabular-nums text-muted-foreground"
            >
              {activeCount}
            </span>
          ) : null}
        </button>
      </div>
    </div>
  )
})
