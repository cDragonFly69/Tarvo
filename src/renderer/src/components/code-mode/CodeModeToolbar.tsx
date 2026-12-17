import { useTranslate } from '@/i18n/use-translate'
import {
  useCodeMode,
  openCodeFolder,
  openCurrentCodeProject,
  type CodeProjectSession
} from './code-project-session'
import { selectKnownWorktreeById } from '@/store/workspaces/selection/known-worktree-selection'
import { useAppStore } from '@/store'
import { branchRefLabel } from '../../../../shared/git/refs/branch-ref-label'
import { ToolButton } from './EditorTabs'
import { FolderOpen, GitBranch, SaveAll, RefreshCw, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { hasWindowsNativeTitleBar } from '@/app-shell/chrome/app-window-chrome'
import type { Documents } from './openidea-documents'
import { useStore } from 'zustand'
import type { ReactNode } from 'react'
import { SidebarModeBrand } from '@/app-shell/chrome/SidebarModeBrand'

export function CodeModeToolbar({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div data-code-mode-brand-row="" className="flex shrink-0 items-center gap-3 px-2 pt-2 pb-1">
      <SidebarModeBrand />
      {children}
    </div>
  )
}

export function ProjectToolbar({
  children,
  session,
  documents,
  refresh,
  saveAll
}: {
  children: ReactNode
  session: CodeProjectSession
  documents: Documents
  refresh: () => void
  saveAll: () => void
}) {
  const t = useTranslate()
  const conversations = useCodeMode((s) => s.conversationsOpen)
  const { dirty, pending } = useStore(documents.store)
  const latest = useCodeMode((state) => state.latestPath)
  const opening = useCodeMode((state) => state.openingFolder)
  const branch = useAppStore(
    (state) => selectKnownWorktreeById(state, session.worktreeId, session.executionHostId)?.branch
  )

  return (
    <CodeModeToolbar>
      <div
        className="flex min-w-0 flex-1 items-center gap-2 pr-2"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <ToolButton
          label={t('codeMode.openFolder', 'Open folder…')}
          disabled={opening}
          onClick={() => void openCodeFolder()}
        >
          <FolderOpen />
        </ToolButton>
        {session.source === 'folder' ? (
          <Button variant="ghost" size="sm" onClick={openCurrentCodeProject}>
            {t('codeMode.currentWorkspace', 'Current workspace')}
          </Button>
        ) : null}
        <span
          data-code-project-root=""
          title={session.root}
          className="min-w-0 truncate font-mono text-xs text-muted-foreground"
        >
          {session.root}
        </span>
        {branch ? (
          <span className="hidden max-w-48 shrink-0 items-center gap-1 text-xs text-muted-foreground md:flex">
            <GitBranch className="size-3.5 shrink-0" />
            <span className="truncate">{branchRefLabel(branch)}</span>
          </span>
        ) : null}
        <span className="max-w-36 shrink-0 truncate text-xs text-muted-foreground">
          {session.executionHostId === 'local'
            ? t('codeMode.localHost', 'Local')
            : session.executionHostId}
        </span>
        <span
          className="min-w-0 flex-1 self-stretch"
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        />
        {children}
        {latest ? (
          <Button
            variant="ghost"
            size="xs"
            title={latest}
            className="hidden min-w-0 max-w-56 lg:flex"
            onClick={() => documents.open(latest)}
          >
            <span className="truncate">
              {t('codeMode.latestChange', 'Latest change · {{path}}', { path: latest })}
            </span>
          </Button>
        ) : null}
        {dirty.size ? (
          <span
            data-code-unsaved=""
            className="shrink-0 text-xs text-muted-foreground"
            title={[...dirty].join('\n')}
          >
            {t('codeMode.unsaved', 'Unsaved: {{total}}', { total: dirty.size })}
          </span>
        ) : null}
        <ToolButton
          label={t('codeMode.saveAll', 'Save all')}
          disabled={!dirty.size || pending.size > 0}
          onClick={saveAll}
        >
          <SaveAll />
        </ToolButton>
        <ToolButton
          label={t('codeMode.refresh', 'Refresh')}
          showLabel={hasWindowsNativeTitleBar}
          onClick={refresh}
        >
          <RefreshCw />
        </ToolButton>
        <ToolButton
          label={t('codeMode.conversations', 'Agent conversations')}
          active={conversations}
          showLabel={hasWindowsNativeTitleBar}
          onClick={() => useCodeMode.setState({ conversationsOpen: !conversations })}
        >
          <MessageSquare />
        </ToolButton>
      </div>
    </CodeModeToolbar>
  )
}
