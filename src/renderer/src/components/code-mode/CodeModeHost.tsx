import { CodeCommands } from './CodeCommands'
import { useDocumentDarkTheme } from '@/hooks/theme/use-document-dark-theme'
import { themes, editorStyle, readTheme, saveTheme, workbenchStyle } from './editor-themes'
import { DatabaseExplorer } from './DatabaseExplorer'
import { GitChanges } from './GitChanges'
import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { useStore } from 'zustand'
import {
  Database,
  Columns2,
  CommandIcon,
  Ligature,
  FileSearch,
  FolderTree,
  GitBranch,
  Loader2,
  Search,
  SquareTerminal
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PortalContainerContext } from '@/components/ui/portal-container-context'
import { useTranslate } from '@/i18n/use-translate'
import { ProjectToolbar } from './CodeModeToolbar'
import { TitlebarLeftControls } from '@/app-shell/chrome/TitlebarLeftControls'
import type { AppChromeLayout } from '@/app-shell/chrome/use-app-chrome-layout'
import { CODE_PROJECT_SIDEBAR_TOGGLE_EVENT } from './code-project-sidebar-toggle'
import type { WorkbenchChange } from '../../../../shared/code-workbench/workbench-protocol'
import { useCodeProjectGuards } from './use-code-project-guards'
import { CodeConversationPanel } from './CodeConversationPanel'
import { ResizeHandle } from '@/components/pane-resize/PaneSplitResizeHandle'
import { useCodeMode, type CodeProjectSession } from './code-project-session'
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
  const { tabs, current, dirty, errors, loading } = useStore(documents.store)
  const [tool, setTool] = useState<Tool | null>(initial.tool)
  const [expanded, setExpanded] = useState(initial.expanded)
  const [treeRatio, setTreeRatio] = useState(initial.treeRatio)
  const [split, setSplit] = useState<string>()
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
          documents.refresh(undefined, split)
        }
      }),
    [documents, session.id, split]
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
      documents.refresh(resync ? undefined : changes, split)
      if (resync || changes.some((change) => change.kind !== 'update')) {
        setRevision((r) => r + 1)
      }
    },
    [documents, visible, split]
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
  const [root, setRoot] = useState<HTMLElement | null>(null)
  const dark = useDocumentDarkTheme()
  const [choice, setChoice] = useState<string>()
  const scheme = choice ?? readTheme(dark)
  const theme = workbenchStyle(scheme, dark)
  const [ligatures, setLigatures] = useState(false)
  const [panel, setPanel] = useState<'git' | 'database' | null>(null)
  const [commands, setCommands] = useState(false)
  const second = useStore(documents.store, () => (split ? documents.model(split) : undefined))
  const other = pane.tabs.find((tab) => tab.input.key !== path && documents.model(tab.input.key))
  const actions = useCodeActions({
    session,
    documents,
    visible,
    active,
    setTool,
    commands: () => setCommands(true)
  })
  const splitEditor = () => {
    if (split && second && split !== path) {
      setSplit(undefined)
      return
    }
    if (!path || !other) {
      return
    }
    documents.open(path)
    setSplit(path)
    documents.activate(other.id)
  }
  const choose = (name: string) => {
    saveTheme(name)
    setChoice(name)
  }
  const palette = [
    [t('codeMode.files', 'Go to file'), actions.files],
    [t('codeMode.text', 'Find in files'), actions.text],
    [t('codeMode.saveAll', 'Save all'), actions.saveAll],
    [t('codeMode.terminal', 'New terminal'), actions.terminal],
    [t('codeMode.database', 'Database'), () => setPanel('database')],
    [t('codeMode.gitDiff', 'Git Diff'), () => setPanel('git')],
    ...themes.map((name) => [name, () => choose(name)] as const)
  ] as const
  const toggle = (id: Tool) => setTool((old) => (old === id ? null : id))
  useEffect(() => {
    const onToggleProject = (): void => setTool((old) => (old === 'project' ? null : 'project'))
    window.addEventListener(CODE_PROJECT_SIDEBAR_TOGGLE_EVENT, onToggleProject)
    return () => window.removeEventListener(CODE_PROJECT_SIDEBAR_TOGGLE_EVENT, onToggleProject)
  }, [])
  const tools = { open: documents.open, files, revision }
  return (
    <PortalContainerContext value={root ?? undefined}>
      <section
        ref={setRoot}
        data-code-mode=""
        data-openidea=""
        data-tcode-theme-kind={theme.colorScheme}
        aria-label={t('codeMode.title', 'Code mode')}
        inert={!visible}
        aria-hidden={!visible || undefined}
        className="absolute inset-0 z-20 flex min-h-0 flex-col overflow-hidden bg-background"
        style={{ display: visible ? undefined : 'none', ...theme }}
      >
        <CodeCommands open={visible && commands} setCommands={setCommands} palette={palette} />
        <header
          data-code-titlebar=""
          className="titlebar-left shrink-0 gap-2 pr-(--window-controls-width)"
        >
          <TitlebarLeftControls
            layout={layout}
            codeSidebar={{ onToggle: () => toggle('project'), disabled: false }}
          />
        </header>
        <ProjectToolbar
          session={session}
          documents={documents}
          refresh={refresh}
          saveAll={actions.saveAll}
        >
          <select
            className="max-w-36 rounded-md border bg-card px-2 py-1 text-xs"
            aria-label={t('codeMode.theme', 'Code theme')}
            value={scheme}
            onChange={(e) => choose(e.target.value)}
          >
            {themes.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <ToolButton
            label={t('codeMode.ligatures', 'Ligatures')}
            active={ligatures}
            onClick={() => setLigatures(!ligatures)}
          >
            <Ligature />
          </ToolButton>
          <ToolButton
            label={t('codeMode.split', 'Split editor')}
            disabled={!other}
            active={!!second && split !== path}
            onClick={splitEditor}
          >
            <Columns2 />
          </ToolButton>
          <ToolButton label={t('codeMode.commands', 'Commands')} onClick={() => setCommands(true)}>
            <CommandIcon />
          </ToolButton>
        </ProjectToolbar>
        <div className="flex min-h-0 flex-1 gap-1 bg-muted/50 p-1.5">
          <nav data-code-activity="" className="flex shrink-0 flex-col items-center gap-1 py-1">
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
            <ToolButton
              label={t('codeMode.gitDiff', 'Git Diff')}
              active={panel === 'git'}
              onClick={() => setPanel(panel === 'git' ? null : 'git')}
            >
              <GitBranch />
            </ToolButton>
            <ToolButton
              label={t('codeMode.database', 'Database')}
              active={panel === 'database'}
              onClick={() => setPanel(panel === 'database' ? null : 'database')}
            >
              <Database />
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
                        replace={documents.replace}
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
                    data-editor-breadcrumb=""
                    className="truncate border-b border-border px-3 py-1.5 font-mono text-xs text-muted-foreground"
                    title={path}
                  >
                    {path.split('/').join('  ›  ')}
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
                <div className="flex min-h-0 flex-1" style={editorStyle(scheme, ligatures)}>
                  <div className="flex min-w-0 flex-1 flex-col">
                    {current ? (
                      <OpenIdeaEditor documents={documents} model={current} visible={visible} />
                    ) : loading ? (
                      <Loader2 className="m-auto size-4 animate-spin motion-reduce:animate-none" />
                    ) : !active ? (
                      <EmptyEditor actions={actions} showProject={tool !== 'project'} />
                    ) : null}
                  </div>
                  {second && split !== path ? (
                    <div data-secondary={split} className="flex min-w-0 flex-1 flex-col border-l">
                      <div className="truncate px-3 py-1 text-xs">{split}</div>
                      <OpenIdeaEditor
                        documents={documents}
                        visible={visible}
                        model={second}
                        secondary
                      />
                    </div>
                  ) : null}
                </div>
                {panel ? (
                  <div data-code-panel="" className="flex h-2/5 min-h-48 flex-col border-t bg-card">
                    {panel === 'database' ? (
                      <DatabaseExplorer />
                    ) : (
                      <GitChanges session={session} revision={revision} />
                    )}
                  </div>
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
    </PortalContainerContext>
  )
}

export default function CodeModeHost({ layout }: Props): React.JSX.Element | null {
  const session = useCodeMode((state) => state.session)
  return session ? <CodeProject key={session.id} session={session} layout={layout} /> : null
}
