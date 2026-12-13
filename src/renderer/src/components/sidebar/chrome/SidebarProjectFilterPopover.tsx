import React, { useMemo, useState } from 'react'
import { Check, Folder, FolderPlus, Search, X } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RepoMark } from '@/components/repo/RepoMark'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import type { Repo } from '../../../../../shared/repository/repo-types'

function projectMonogram(name: string): string {
  const cleaned = name.trim()
  if (!cleaned) {
    return 'PR'
  }
  const parts = cleaned.split(/[\s_-]+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0]!.charAt(0)}${parts[1]!.charAt(0)}`.toUpperCase()
  }
  if (cleaned.length >= 2) {
    const first = cleaned.at(0) ?? ''
    const last = cleaned.at(-1) ?? ''
    return `${first}${last}`.toUpperCase()
  }
  return cleaned.toUpperCase()
}

function repoLabel(repo: Repo): string {
  if (repo.displayName?.trim()) {
    return repo.displayName.trim()
  }
  const parts = repo.path.split(/[\\/]/).filter(Boolean)
  return parts.at(-1) || repo.path
}

function ProjectBadgeIcon({ repo }: { repo: Repo }): React.JSX.Element {
  const repoIcon = repo.repoIcon
  const hasCustomMark = repoIcon && !(repoIcon.type === 'lucide' && repoIcon.name === 'Folder')
  if (hasCustomMark) {
    return <RepoMark repo={repo} size="sm" />
  }
  const label = repoLabel(repo)
  return (
    <span
      aria-hidden
      className="inline-grid size-[18px] shrink-0 place-items-center rounded-[5px] bg-blue-500/15 text-[9.5px] font-bold leading-none tracking-tight text-blue-600 dark:bg-blue-400/20 dark:text-blue-300"
    >
      {projectMonogram(label)}
    </span>
  )
}

function SelectedCheckBadge(): React.JSX.Element {
  return (
    <span
      aria-hidden
      className="absolute -bottom-0.5 -right-0.5 grid size-3.5 place-items-center rounded-full bg-purple-600 text-white ring-2 ring-popover dark:bg-purple-500"
    >
      <Check className="size-2.5" strokeWidth={3} />
    </span>
  )
}

/**
 * 1:1 T3 Code-style project filter popover button:
 * - Folder button with soft purple active highlight
 * - Search input with 1.5px purple bottom border
 * - "Add project", "All projects" (with bottom-right purple check badge when active), and live repo list
 */
export function SidebarProjectFilterButton(): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const repos = useAppStore((s) => s.repos)
  const filterRepoIds = useAppStore((s) => s.filterRepoIds)
  const setFilterRepoIds = useAppStore((s) => s.setFilterRepoIds)
  const openModal = useAppStore((s) => s.openModal)

  const allSelected = filterRepoIds.length === 0
  const selectedRepoId = filterRepoIds.length === 1 ? filterRepoIds[0]! : null

  const filteredRepos = useMemo(() => {
    const q = query.trim().toLowerCase()
    const visible = repos.filter((repo) => !repo.hiddenAt)
    if (!q) {
      return visible
    }
    return visible.filter((repo) => {
      const name = repoLabel(repo).toLowerCase()
      return name.includes(q) || repo.path.toLowerCase().includes(q)
    })
  }, [repos, query])

  const handleOpenChange = (nextOpen: boolean): void => {
    setOpen(nextOpen)
    if (!nextOpen) {
      setQuery('')
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-sidebar-project-filter=""
          aria-label={t('sidebar.projectPicker.triggerLabel', 'Filter by project')}
          title={t('sidebar.projectPicker.triggerLabel', 'Filter by project')}
          className={cn(
            'relative inline-flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors',
            open || !allSelected
              ? 'bg-purple-500/14 text-foreground dark:bg-purple-400/20'
              : 'text-worktree-sidebar-foreground/70 hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground'
          )}
        >
          <Folder className="size-[17px]" strokeWidth={1.75} aria-hidden />
          {!allSelected ? (
            <span
              aria-hidden
              className="absolute right-1 top-1 size-1.5 rounded-full bg-purple-600 dark:bg-purple-400"
            />
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={6}
        className="w-[264px] rounded-2xl border border-border/85 bg-popover p-2 text-popover-foreground shadow-floating"
      >
        <div className="mb-1.5 flex items-center gap-2 border-b-[1.5px] border-purple-500/80 px-1.5 pt-1 pb-2 dark:border-purple-400/80">
          <Search className="size-4 shrink-0 text-muted-foreground/80" strokeWidth={1.75} />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('sidebar.projectPicker.searchPlaceholder', 'Search projects...')}
            aria-label={t('sidebar.projectPicker.searchPlaceholder', 'Search projects...')}
            className="min-w-0 flex-1 bg-transparent text-[13.5px] leading-5 text-foreground placeholder:text-muted-foreground/75 outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('common.clear', 'Clear')}
              className="inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-col gap-0.5">
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              openModal('add-repo')
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[13.5px] font-medium text-foreground transition-colors hover:bg-accent"
          >
            <span className="relative flex size-5 shrink-0 items-center justify-center">
              <FolderPlus className="size-[18px] text-muted-foreground" strokeWidth={1.7} />
            </span>
            <span className="min-w-0 flex-1 truncate">
              {t('sidebar.projectPicker.addProject', 'Add project')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFilterRepoIds([])
              setOpen(false)
            }}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[13.5px] font-medium text-foreground transition-colors',
              allSelected ? 'bg-accent' : 'hover:bg-accent/70'
            )}
          >
            <span className="relative flex size-5 shrink-0 items-center justify-center">
              <Folder className="size-[18px] text-muted-foreground" strokeWidth={1.7} />
              {allSelected ? <SelectedCheckBadge /> : null}
            </span>
            <span className="min-w-0 flex-1 truncate">
              {t('sidebar.projectPicker.allProjects', 'All projects')}
            </span>
          </button>
        </div>

        <div className="scrollbar-sleek mt-0.5 flex max-h-64 flex-col gap-0.5 overflow-y-auto">
          {filteredRepos.map((repo) => {
            const selected = selectedRepoId === repo.id
            const label = repoLabel(repo)
            return (
              <button
                key={repo.id}
                type="button"
                onClick={() => {
                  setFilterRepoIds([repo.id])
                  setOpen(false)
                }}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[13.5px] font-medium text-foreground transition-colors',
                  selected ? 'bg-accent' : 'hover:bg-accent/70'
                )}
              >
                <span className="relative flex size-5 shrink-0 items-center justify-center">
                  <ProjectBadgeIcon repo={repo} />
                  {selected ? <SelectedCheckBadge /> : null}
                </span>
                <span className="min-w-0 flex-1 truncate">{label}</span>
              </button>
            )
          })}
          {filteredRepos.length === 0 ? (
            <div className="px-2.5 py-3 text-center text-xs text-muted-foreground">
              {t('sidebar.projectPicker.noMatches', 'No matching projects')}
            </div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** Compact active-project filter chip shown under the top row when filtered to a single project. */
export function SidebarActiveProjectChip(): React.JSX.Element | null {
  const t = useTranslate()
  const repos = useAppStore((s) => s.repos)
  const filterRepoIds = useAppStore((s) => s.filterRepoIds)
  const setFilterRepoIds = useAppStore((s) => s.setFilterRepoIds)

  if (filterRepoIds.length !== 1) {
    return null
  }
  const repo = repos.find((r) => r.id === filterRepoIds[0])
  if (!repo) {
    return null
  }
  const label = repoLabel(repo)
  return (
    <div className="flex items-center gap-1.5 rounded-lg bg-purple-500/10 px-2 py-1 text-xs font-medium text-foreground dark:bg-purple-400/15">
      <ProjectBadgeIcon repo={repo} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <button
        type="button"
        onClick={() => setFilterRepoIds([])}
        aria-label={t('sidebar.projectPicker.allProjects', 'All projects')}
        className="inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-background/60 hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </div>
  )
}
