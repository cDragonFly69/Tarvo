import React, { useMemo } from 'react'
import { Moon } from 'lucide-react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useAppStore } from '@/store/index'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { cn } from '@/lib/class-names'
import { useCompactTopBar } from '../../tab-bar/workspace-bar/use-compact-top-bar'
import { SidebarActivityChoices } from './SidebarActivityChoices'
import { FilterToggleRow } from '../worktree-list/controls/FilterToggleRow'
import { setShowSleepingWorkspacesKeepingActiveRow } from '../worktree-list/controls/sleeping-workspaces-visibility'
import { useSidebarHostScopeOptions } from '../worktree-list/controls/use-sidebar-host-scope-options'
import {
  expandEquivalentExecutionHostIds,
  pickerExecutionHosts
} from '../../../../../shared/execution-host/managed-tavrod-execution-host'
import {
  getCheckedHostRows,
  resolveVisibleWorkspaceHostIds
} from '../../../../../shared/workspace-view/workspace-host-visibility'
import { translateHostDisplayLabel } from '@/runtime/hosts/display/execution-host-label'
import {
  SORT_DISPLAY_ORDER,
  sortChoiceLabel
} from '../worktree-list/controls/sidebar-workspace-option-items'

const hostChipClass = (active: boolean): string =>
  cn(
    'inline-flex h-6 max-w-full items-center truncate rounded-md px-2 text-2xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
    active
      ? 'bg-foreground/10 text-foreground inset-ring-1 inset-ring-foreground/10'
      : 'text-muted-foreground hover:bg-foreground/6 hover:text-foreground'
  )

/** Sort, host and sleeping controls folded into the Projects popover's bottom section. */
export function SidebarProjectDisplayControls({
  onClose
}: {
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  useUiLanguageRevision()
  const compactTopBar = useCompactTopBar()
  const sortBy = useAppStore((s) => s.sortBy)
  const setSortBy = useAppStore((s) => s.setSortBy)
  const showSleepingWorkspaces = useAppStore((s) => s.showSleepingWorkspaces)
  const visibleWorkspaceHostIds = useAppStore((s) => s.visibleWorkspaceHostIds)
  const workspaceHostScope = useAppStore((s) => s.workspaceHostScope)
  const setVisibleWorkspaceHostIds = useAppStore((s) => s.setVisibleWorkspaceHostIds)
  const { hostOptions } = useSidebarHostScopeOptions()
  const sortChoices = SORT_DISPLAY_ORDER.map((id) => ({ id, label: sortChoiceLabel(id, t) }))

  const hosts = useMemo(() => pickerExecutionHosts(hostOptions), [hostOptions])
  const showHosts = hosts.length >= 2
  const checkedHostIds = useMemo(() => {
    if (!showHosts) {
      return new Set<string>()
    }
    const resolved = resolveVisibleWorkspaceHostIds(visibleWorkspaceHostIds, workspaceHostScope)
    const rows = resolved === null ? hosts : getCheckedHostRows(hosts, resolved)
    return new Set(rows.map((host) => host.id))
  }, [hosts, showHosts, visibleWorkspaceHostIds, workspaceHostScope])
  const allHostsVisible = showHosts && checkedHostIds.size === hosts.length

  const selectAllHosts = (): void => {
    if (!allHostsVisible) {
      setVisibleWorkspaceHostIds(null)
    }
  }

  const toggleHost = (hostId: string): void => {
    const checked = checkedHostIds.has(hostId)
    if (checked && checkedHostIds.size <= 1) {
      return
    }
    const nextRows = checked
      ? hosts.filter((host) => checkedHostIds.has(host.id) && host.id !== hostId)
      : hosts.filter((host) => checkedHostIds.has(host.id) || host.id === hostId)
    setVisibleWorkspaceHostIds(
      nextRows.length === hosts.length
        ? null
        : expandEquivalentExecutionHostIds(
            hosts,
            nextRows.map((host) => host.id)
          )
    )
  }

  return (
    <div className="flex flex-col gap-1" data-sidebar-project-display-controls="">
      {compactTopBar ? <SidebarActivityChoices onClose={onClose} /> : null}
      <div className="flex flex-col gap-1 px-1">
        <span className="px-1 text-2xs font-medium text-muted-foreground">
          {t('sidebar.projectPicker.sortLabel', 'Sort')}
        </span>
        <ToggleGroup
          type="single"
          variant="segmented"
          size="sm"
          spacing={1}
          value={sortBy}
          onValueChange={(value) => {
            if (value) {
              setSortBy(value as typeof sortBy)
            }
          }}
          aria-label={t('sidebar.projectPicker.sortLabel', 'Sort')}
          className="flex w-full flex-wrap justify-start"
        >
          {sortChoices.map((choice) => (
            <ToggleGroupItem
              key={choice.id}
              value={choice.id}
              data-project-sort-option={choice.id}
              className="h-6 shrink-0 px-2 text-2xs font-medium hover:bg-foreground/6 data-[state=on]:bg-foreground/10 data-[state=on]:text-foreground data-[state=on]:inset-ring-1 data-[state=on]:inset-ring-foreground/10 dark:hover:bg-foreground/6 dark:data-[state=on]:bg-foreground/10"
            >
              {choice.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {showHosts ? (
        <div className="flex flex-col gap-1 px-1 pt-0.5">
          <span className="px-1 text-2xs font-medium text-muted-foreground">
            {t('sidebar.projectPicker.hostFilterLabel', 'Hosts')}
          </span>
          <div
            role="group"
            aria-label={t('sidebar.projectPicker.hostFilterLabel', 'Hosts')}
            className="flex flex-wrap gap-1 px-1"
          >
            <button
              type="button"
              aria-pressed={allHostsVisible}
              data-project-host-option="all"
              onClick={selectAllHosts}
              className={hostChipClass(allHostsVisible)}
            >
              {t('sidebar.projectPicker.allHosts', 'All hosts')}
            </button>
            {hosts.map((host) => {
              const checked = checkedHostIds.has(host.id)
              const isLastChecked = checked && checkedHostIds.size <= 1
              return (
                <button
                  key={host.id}
                  type="button"
                  aria-pressed={checked}
                  disabled={isLastChecked}
                  data-project-host-option={host.id}
                  onClick={() => toggleHost(host.id)}
                  className={hostChipClass(checked)}
                >
                  {translateHostDisplayLabel(host, t)}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      <FilterToggleRow
        icon={<Moon className="size-3.5" />}
        label={t('sidebar.projectPicker.hideSleeping', 'Hide sleeping')}
        checked={!showSleepingWorkspaces}
        onChange={(hideSleeping) => setShowSleepingWorkspacesKeepingActiveRow(!hideSleeping)}
      />
    </div>
  )
}
