import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { useStore } from 'zustand'
import {
  FileSearch,
  FolderTree,
  FolderOpen,
  GitBranch,
  Loader2,
  MessageSquare,
  RefreshCw,
  SaveAll,
  Search,
  SquareTerminal
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { CodeModeToolbar } from './CodeModeToolbar'
import { TitlebarLeftControls } from '@/app-shell/chrome/TitlebarLeftControls'
import { hasWindowsNativeTitleBar } from '@/app-shell/chrome/app-window-chrome'
import type { AppChromeLayout } from '@/app-shell/chrome/use-app-chrome-layout'
import { CODE_PROJECT_SIDEBAR_TOGGLE_EVENT } from './code-project-sidebar-toggle'
import { useAppStore } from '@/store'
import { selectKnownWorktreeById } from '@/store/workspaces/selection/known-worktree-selection'
import { branchRefLabel } from '../../../../shared/git/refs/branch-ref-label'
import type { WorkbenchChange } from '../../../../shared/code-workbench/workbench-protocol'
import { useCodeProjectGuards } from './use-code-project-guards'
import { CodeConversationPanel } from './CodeConversationPanel'
import { ResizeHandle } from '@/components/pane-resize/PaneSplitResizeHandle'
import {
  useCodeMode,
  openCodeFolder,
  openCurrentCodeProject,
  type CodeProjectSession
} from './code-project-session'
import { projectFiles } from './project-runtime-operations'
import { bindCodeNavigation } from './code-navigation'
import { createDocuments } from './openidea-documents'
import { restoreLayout, persistLayout, type Tool } from './openidea-layout'
import { useCodeProjectChanges } from './use-code-project-changes'
import { useCodeActions } from './use-code-actions'
import { ProjectSearch, ProjectTree } from './ProjectTools'
import { EditorTabs, ToolButton } from './EditorTabs'
import { OpenIdeaEditor } from './OpenIdeaEditor'
import { EmptyEditor } from '@/vendor/openidea/workbench/EditorArea'

type Props = { layout: AppChromeLayout }

function CodeProject({
  session,
  layout
}: Props & { session: CodeProjectSession }): React.JSX.Element {
  const t = useTranslate()
  const visible = useCodeMode((state) => state.visible)
  const conversations = useCodeMode((state) => state.conversationsOpen)
  const ratio = useCodeMode((state) => state.editorRatio)
  const latest = useCodeMode((state) => state.latestPath)
  const opening = useCodeMode((state) => state.openingFolder)
  const branch = useAppStore(
    (state) => selectKnownWorktreeById(state, session.worktreeId, session.executionHostId)?.branch
  )
  const [initial] = useState(() => restoreLayout(session))
  const [files] = useState(() => projectFiles(session))
  const [documents] = useState(() =>
    createDocuments(
      {
        read: (path, signal) => files.request('readFile', { path }, signal),
        write: (args, signal) => files.request('writeFile', args, signal)
      },
      initial.tabs
    )
  )
  const { tabs, current, dirty, errors, pending, loading } = useStore(documents.store)
  const [tool, setTool] = useState<Tool | null>(initial.tool)
  const [expanded, setExpanded] = useState(initial.expanded)
  const [treeRatio, setTreeRatio] = useState(initial.treeRatio)
  const [revision, setRevision] = useState(0)
  const [resizing, setResizing] = useState(false)
  const pane = tabs.panes[tabs.activePane]
  const active = pane.tabs.find((tab) => tab.id === pane.active)
  const path = active?.input.key
  const error = path ? errors.get(path) : undefined
  useCodeProjectGuards(session, documents)
  useLayoutEffect(() => (visible ? bindCodeNavigation(documents) : undefined), [visible, documents])
  useLayoutEffect(() => documents.start(), [documents])
  useEffect(
    () =>
      useCodeMode.subscribe((next, previous) => {
        if (next.session?.id === session.id && next.visible && !previous.visible) {
          documents.refresh()
        }
      }),
    [documents, session.id]
  )
  useEffect(
    () => persistLayout(session, { tabs, tool, expanded, treeRatio }),
    [session, tabs, tool, expanded, treeRatio]
  )
  const onChanges = useCallback(
    (changes: WorkbenchChange[], resync: boolean) => {
      if (!visible) {
        return
      }
      documents.refresh(resync ? undefined : changes)
      if (resync || changes.some((change) => change.kind !== 'update')) {
        setRevision((r) => r + 1)
      }
    },
    [documents, visible]
  )
  useCodeProjectChanges(session, onChanges)
  const refresh = useCallback(() => onChanges([], true), [onChanges])
  useEffect(() => {
    if (!visible) {
      return
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [visible, refresh])
  const actions = useCodeActions({ session, documents, visible, active, setTool })
  const toggle = (id: Tool) => setTool((old) => (old === id ? null : id))
  useEffect(() => {
    const onToggleProject = (): void => setTool((old) => (old === 'project' ? null : 'project'))
    window.addEventListener(CODE_PROJECT_SIDEBAR_TOGGLE_EVENT, onToggleProject)
    return () => window.removeEventListener(CODE_PROJECT_SIDEBAR_TOGGLE_EVENT, onToggleProject)
  }, [])
  const tools = { open: documents.open, files, revision }
  return (
    <section
      data-code-mode=""
      data-openidea=""
      aria-label={t('codeMode.title', 'Code mode')}
      inert={!visible}
      aria-hidden={!visible || undefined}
      className="absolute inset-0 z-20 flex min-h-0 flex-col overflow-hidden bg-background"
      style={{ display: visible ? undefined : 'none' }}
    >
      <header
        data-code-titlebar=""
        className="titlebar-left shrink-0 gap-2 pr-(--window-controls-width)"
      >
        <TitlebarLeftControls
          layout={layout}
          codeSidebar={{ onToggle: () => toggle('project'), disabled: false }}
        />
      </header>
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
            onClick={actions.saveAll}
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
      <div className="flex min-h-0 flex-1 gap-1 bg-muted/50 p-1.5">
        <nav className="flex shrink-0 flex-col items-center gap-1 py-1">
          <ToolButton
            label={t('codeMode.project', 'Project')}
            active={tool === 'project'}
            onClick={() => toggle('project')}
          >
            <FolderTree />
          </ToolButton>
          <ToolButton
            label={t('codeMode.files', 'Go to file')}
            active={tool === 'files'}
            onClick={() => toggle('files')}
          >
            <FileSearch />
          </ToolButton>
          <ToolButton
            label={t('codeMode.text', 'Find in files')}
            active={tool === 'text'}
            onClick={() => toggle('text')}
          >
            <Search />
          </ToolButton>
          <span className="flex-1" />
          <ToolButton label={t('codeMode.terminal', 'New terminal')} onClick={actions.terminal}>
            <SquareTerminal />
          </ToolButton>
        </nav>
        <div className="flex min-w-0 flex-1">
          <div
            className="flex min-w-0 gap-1"
            style={{ flex: conversations ? `${ratio} 1 0%` : '1 1 0%' }}
          >
            {tool && visible ? (
              <>
                <aside
                  data-tool={tool}
                  className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card px-1 text-card-foreground motion-safe:animate-in motion-safe:fade-in"
                  style={{
                    flex: `${treeRatio} 1 0%`,
                    minWidth: 'min(40%, 180px)',
                    maxWidth: '55%'
                  }}
                >
                  {tool === 'project' ? (
                    <ProjectTree
                      {...tools}
                      name={session.name}
                      selected={path}
                      expanded={expanded}
                      onExpandedChange={setExpanded}
                    />
                  ) : (
                    <ProjectSearch
                      key={tool}
                      {...tools}
                      tool={tool}
                      onExit={() => setTool('project')}
                    />
                  )}
                </aside>
                <ResizeHandle
                  thin
                  direction="horizontal"
                  onResizeStart={() => setResizing(true)}
                  onResizeEnd={() => setResizing(false)}
                  onRatioChange={(value) => setTreeRatio(Math.min(0.55, Math.max(0.14, value)))}
                />
              </>
            ) : null}
            <div
              data-editor-area=""
              className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-editor-surface"
              style={{
                flex: tool ? `${1 - treeRatio} 1 0%` : '1 1 0%',
                pointerEvents: resizing ? 'none' : undefined
              }}
            >
              {active ? (
                <EditorTabs documents={documents} close={actions.close} revert={actions.revert} />
              ) : null}
              {path ? (
                <div
                  className="truncate border-b border-border px-3 py-1.5 font-mono text-xs text-muted-foreground"
                  title={path}
                >
                  {path}
                </div>
              ) : null}
              {error && path ? (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 border-b border-border p-2 text-xs break-all text-destructive"
                >
                  {error}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      active && dirty.has(path)
                        ? actions.revert(active)
                        : void documents.reload(path)
                    }
                  >
                    {dirty.has(path)
                      ? t('codeMode.revert', 'Revert file')
                      : t('codeMode.retry', 'Retry')}
                  </Button>
                </div>
              ) : null}
              {current ? (
                <OpenIdeaEditor documents={documents} model={current} visible={visible} />
              ) : loading ? (
                <Loader2 className="m-auto size-4 animate-spin motion-reduce:animate-none" />
              ) : !active ? (
                <EmptyEditor actions={actions} showProject={tool !== 'project'} />
              ) : null}
            </div>
          </div>
          {conversations ? (
            <ResizeHandle
              thin
              direction="horizontal"
              onResizeStart={() => setResizing(true)}
              onResizeEnd={() => setResizing(false)}
              onRatioChange={(editorRatio) => useCodeMode.setState({ editorRatio })}
            />
          ) : null}
          <CodeConversationPanel session={session} />
        </div>
      </div>
    </section>
  )
}

export default function CodeModeHost({ layout }: Props): React.JSX.Element | null {
  const session = useCodeMode((state) => state.session)
  return session ? <CodeProject key={session.id} session={session} layout={layout} /> : null
}
