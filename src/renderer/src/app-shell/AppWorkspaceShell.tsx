import { memo, Suspense, useCallback, useRef } from 'react'
import { GitPipelinePreviewHost } from '@/components/native-chat/composer/git-pipeline/GitPipelinePreviewHost'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { usePluginViewCaptureStore } from '@/store/plugins/capture/plugin-view-capture'
import { useCodeMode } from '@/components/code-mode/code-project-session'
import { useBotShareReceiveRequest } from '@/components/bots/sharing/bot-share-receive-open'
import { useHandToBotRequest } from '@/components/bots/hand-to-bot/hand-to-bot-open'
import { pendingCreationOpensNativeChat } from '@/lib/workspace/creation/pending-worktree-creation'
import { showsFloatingRightSidebarToggle } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import Sidebar from '../components/sidebar/index'
import { AppRail } from '../components/app-rail/AppRail'
import { APP_RAIL_WIDTH } from '../components/app-rail/app-rail-layout'
import RightSidebar from '../components/right-sidebar/RightSidebar'
import { RecoverableRenderErrorBoundary } from '../components/error-boundaries/RecoverableRenderErrorBoundary'
import { FloatingTerminalToggleButton } from '../components/floating-terminal/trigger/FloatingTerminalToggleButton'
import { TerminalWorkbenchContainer } from '../components/terminal/workbench/TerminalWorkbenchContainer'
import type { VirtualizedScrollAnchor } from '../lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'
import { TitlebarLeftControls } from './chrome/TitlebarLeftControls'
import { AppShellLeftColumn } from './chrome/AppShellLeftColumn'
import { useCodexResponsiveSidebars } from './use-codex-responsive-sidebars'
import { useRailPageFocusRecovery } from './chrome/use-rail-page-focus-recovery'
import { RightSidebarToggle } from './chrome/RightSidebarToggle'
import { TitlebarMainStrip } from './chrome/TitlebarMainStrip'
import type { AppChromeLayout } from './chrome/use-app-chrome-layout'
import type { FloatingWorkspacePanelState } from '../components/floating-terminal/workspace/use-floating-workspace-panel'

// Skips the shell render each workspace switch causes; its props only change on toggle.
const MemoFloatingTerminalToggleButton = memo(FloatingTerminalToggleButton)

const Landing = lazy(() => import('../components/onboarding/landing/Landing'))
const WorktreeCreationPanel = lazy(
  () => import('../components/worktree-creation/WorktreeCreationPanel')
)
const PendingNativeChatCreation = lazy(
  () => import('../components/worktree-creation/PendingNativeChatCreation')
)
const TaskPage = lazy(() => import('../components/task-page/TaskPage'))
const AutomationsPage = lazy(() => import('../components/automations/AutomationsPage'))
const ActivityPrototypePage = lazy(() => import('../components/activity/ActivityPrototypePage'))
const Settings = lazy(() => import('../components/settings/Settings'))
const SkillsPage = lazy(() => import('../components/skills/SkillsPage'))
const ArtifactsPage = lazy(() => import('../components/artifacts/ArtifactsPage'))
const BotsDirectoryPage = lazy(() => import('../components/bots/BotsDirectoryPage'))
const KettuUsagePage = lazy(() => import('../components/stats/kettu-usage/KettuUsagePage'))
const WorkspaceSpacePage = lazy(() => import('../components/workspace-space/WorkspaceSpacePage'))
const MobilePage = lazy(() => import('../components/mobile/MobilePage'))
const KnowledgePage = lazy(() => import('../components/tavro-tools/KnowledgePage'))
const ImageStudioPage = lazy(() => import('../components/tavro-tools/ImageStudioPage'))
const HandToBotFlow = lazy(() =>
  import('../components/bots/hand-to-bot/HandToBotFlow').then((module) => ({
    default: module.HandToBotFlow
  }))
)
const BotTemplatesDialog = lazy(() => import('../components/bots/templates/BotTemplatesDialog'))
const BotShareReceiveFlow = lazy(() =>
  import('../components/bots/sharing/BotShareReceiveFlow').then((module) => ({
    default: module.BotShareReceiveFlow
  }))
)
const GitHubInstallMount = lazy(() =>
  import('../components/bots/github/GitHubInstallMount').then((module) => ({
    default: module.GitHubInstallMount
  }))
)
const Terminal = lazy(() => import('../components/terminal/workbench/Terminal'))
const StatusBar = lazy(() =>
  import('../components/status-bar/StatusBar').then((module) => ({ default: module.StatusBar }))
)
const loadCodeModeHost = () => import('../components/code-mode/CodeModeHost')
const CodeModeHost = lazy(loadCodeModeHost)

type WorktreeSidebarScrollRefs = {
  scrollOffsetRef: React.MutableRefObject<number>
  scrollAnchorRef: React.MutableRefObject<VirtualizedScrollAnchor>
}

function WorktreeSidebar({
  layout,
  scrollRefs
}: {
  layout: AppChromeLayout
  scrollRefs: WorktreeSidebarScrollRefs
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <RecoverableRenderErrorBoundary
      boundaryId="sidebar.worktrees"
      surface="sidebar"
      resetKey={layout.activeView}
      title={t('auto.App.1468601e7b', 'The workspace list hit an error.')}
      description={
        layout.leftTitlebarChromeLayout.shouldMount
          ? t(
              'auto.App.bdc71dddc9',
              'The active workspace remains open. Retry the list or switch views.'
            )
          : t(
              'auto.App.cba0fafda5',
              'The active page remains open. Retry the list or switch views.'
            )
      }
    >
      <Sidebar
        worktreeScrollOffsetRef={scrollRefs.scrollOffsetRef}
        worktreeScrollAnchorRef={scrollRefs.scrollAnchorRef}
      />
    </RecoverableRenderErrorBoundary>
  )
}

// A chat-bound creation shows the chat itself, usable before its worktree exists.
function PendingCreationSurface(props: {
  creationId: string
  reserveLeftTitlebarSpace: boolean
}): React.JSX.Element {
  const opensChat = useAppStore((s) => {
    const entry = s.pendingWorktreeCreations[props.creationId]
    return entry ? pendingCreationOpensNativeChat(entry) : false
  })
  return opensChat ? <PendingNativeChatCreation {...props} /> : <WorktreeCreationPanel {...props} />
}

function BotShareReceiveMount(): React.JSX.Element | null {
  const request = useBotShareReceiveRequest()
  return request ? (
    <Suspense fallback={null}>
      <BotShareReceiveFlow key={request.key} request={request} />
    </Suspense>
  ) : null
}

function BotTemplatesMount(): React.JSX.Element | null {
  const open = useAppStore((s) => s.activeModal === 'bot-templates')
  return open ? (
    <Suspense fallback={null}>
      <BotTemplatesDialog />
    </Suspense>
  ) : null
}

function HandToBotMount(): React.JSX.Element | null {
  const request = useHandToBotRequest()
  return request ? (
    <Suspense fallback={null}>
      <HandToBotFlow key={request.key} request={request} />
    </Suspense>
  ) : null
}

function ActivePage({ layout }: { layout: AppChromeLayout }): React.JSX.Element {
  const { activeView, hasActiveWorktree, activePendingCreationId, creationLayoutActive } = layout
  return (
    <>
      {activeView === 'settings' ? <Settings /> : null}
      {activeView === 'skills' ? <SkillsPage /> : null}
      {activeView === 'artifacts' ? <ArtifactsPage /> : null}
      {activeView === 'bots' ? <BotsDirectoryPage /> : null}
      {activeView === 'usage' ? <KettuUsagePage /> : null}
      {activeView === 'tasks' ? <TaskPage /> : null}
      {activeView === 'automations' ? <AutomationsPage /> : null}
      {activeView === 'activity' ? <ActivityPrototypePage /> : null}
      {activeView === 'space' ? <WorkspaceSpacePage /> : null}
      {activeView === 'mobile' ? <MobilePage /> : null}
      {activeView === 'knowledge' ? <KnowledgePage /> : null}
      {activeView === 'image-studio' ? <ImageStudioPage /> : null}
      <BotShareReceiveMount />
      <BotTemplatesMount />
      <HandToBotMount />
      <Suspense fallback={null}>
        <GitHubInstallMount />
      </Suspense>
      {activeView === 'terminal' && creationLayoutActive && activePendingCreationId ? (
        <PendingCreationSurface
          creationId={activePendingCreationId}
          reserveLeftTitlebarSpace={layout.leftTitlebarChromeLayout.shouldMount}
        />
      ) : null}
      {activeView === 'terminal' && !hasActiveWorktree && !creationLayoutActive ? (
        <Landing />
      ) : null}
    </>
  )
}

export function AppWorkspaceShell(props: {
  layout: AppChromeLayout
  floatingWorkspace: FloatingWorkspacePanelState
}): React.JSX.Element {
  const t = useTranslate()
  const { layout, floatingWorkspace } = props
  const codeModeVisible = useCodeMode((state) => state.visible)
  const statusBarVisible = useAppStore((s) => s.statusBarVisible)
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const hasCodeSession = useCodeMode((state) => state.session !== null)
  const titlebarLeftControls = <TitlebarLeftControls layout={layout} />
  const pageColumnRef = useRef<HTMLDivElement | null>(null)
  useRailPageFocusRecovery(pageColumnRef)
  useCodexResponsiveSidebars()
  const titlebarMainStrip = <TitlebarMainStrip layout={layout} />
  // Keep scroll memory above sidebar view remounts to preserve list position.
  const scrollOffsetRef = useRef(0)
  const scrollAnchorRef = useRef<VirtualizedScrollAnchor>(null)
  const sidebarScrollRefs = { scrollOffsetRef, scrollAnchorRef }
  const { setOpenWithFocus } = floatingWorkspace
  // `tavro plugin shot` captures the right sidebar, which the parked launcher floats over.
  const capturingPluginShot = usePluginViewCaptureStore((s) => s.capturing)
  const toggleFloatingWorkspace = useCallback(
    () => setOpenWithFocus((open) => !open),
    [setOpenWithFocus]
  )
  const showStatusBar = statusBarVisible && !codeModeVisible
  const showFloatingRightToggle = showsFloatingRightSidebarToggle(layout)
  const showFloatingTopRightActions = layout.workspaceChromeActive || layout.creationLayoutActive
  const statusBarDockedInRightSidebar = layout.showRightSidebarControls && rightSidebarOpen
  const statusBarNode =
    showStatusBar && statusBarDockedInRightSidebar ? (
      <Suspense fallback={null}>
        <RecoverableRenderErrorBoundary
          boundaryId="overlay.status-bar"
          surface="overlay"
          resetKey={layout.activeView}
          title={t('auto.App.2e8ff36f94', 'The status bar hit an error.')}
          description={t('auto.App.8a023cea1f', 'Retry the status bar to remount its controls.')}
        >
          <StatusBar floatingTerminalOpen={floatingWorkspace.open} placement="bottom" />
        </RecoverableRenderErrorBoundary>
      </Suspense>
    ) : null

  return (
    // Avoid active-worktree reset keys that remount whole surfaces during wake.
    <RecoverableRenderErrorBoundary
      boundaryId="app.workspace-shell"
      surface="workspace-shell"
      resetKey={layout.activeView}
      title={t('auto.App.df1d56bf87', 'The workspace shell hit an error.')}
      description={t(
        'auto.App.8504ddf267',
        'The app is still running. Retry the shell or use the menu to report the crash details.'
      )}
    >
      <div className="relative flex flex-row flex-1 min-h-0 overflow-hidden">
        <div
          data-collaboration-mode=""
          className="contents"
          inert={codeModeVisible}
          aria-hidden={codeModeVisible || undefined}
          style={{ visibility: codeModeVisible ? 'hidden' : undefined }}
        >
          {/* Keep the non-workspace titlebar from spanning the right sidebar. */}
          <div className="flex flex-col flex-1 min-w-0 min-h-0">
            {/* Workspace tab groups reach the top; other pages retain the titlebar. */}
            {!layout.leftTitlebarChromeLayout.shouldMount ? (
              <div className="titlebar">
                <div
                  className="flex items-center shrink-0 mr-2"
                  // Why: a rail page lays the left segment out as Workspaces does for the saved state, so Back/Forward
                  // keep their x across the switch; untinted, because the list itself is not on screen.
                  style={
                    layout.listHiddenByRailPage && layout.savedSidebarOpen
                      ? {
                          width: APP_RAIL_WIDTH + layout.sidebarWidth,
                          alignSelf: 'stretch',
                          marginRight: 0
                        }
                      : undefined
                  }
                >
                  {titlebarLeftControls}
                </div>
                {titlebarMainStrip}
              </div>
            ) : null}
            <div className="flex flex-row flex-1 min-h-0 overflow-hidden">
              <AppShellLeftColumn
                layout={layout}
                titlebarLeftControls={titlebarLeftControls}
                rail={
                  <AppRail
                    listVisible={layout.showSidebar && layout.sidebarOpen}
                    style={layout.leftSidebarStyle}
                  />
                }
                list={<WorktreeSidebar layout={layout} scrollRefs={sidebarScrollRefs} />}
              />
              <div
                className="flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden"
                data-workspace-shell-content=""
              >
                {/* Every page sits under the top bar; window controls and board sheets rely on it. */}
                {layout.stackedSidebarOpen ? (
                  <div className="titlebar">{titlebarMainStrip}</div>
                ) : null}
                <div className="relative flex flex-1 min-w-0 min-h-0 overflow-hidden">
                  {/* Match the open sidebar header’s alignment to prevent toggle jitter.
                      The slot is pointer-events-none so it does not cover the tab strip; the toggle button opts back in. */}
                  {showFloatingTopRightActions && (
                    <div
                      className="pointer-events-none absolute top-0 z-10 flex h-(--app-header-height) max-w-[calc(100%-1rem)] items-center gap-1.5"
                      style={
                        {
                          // Why: --window-controls-width keeps the toggle clear of the fixed window-controls overlay (138px on custom chrome, 0px otherwise); no internal spacer — one would cover the pane-actions Ellipsis button with an unclickable div.
                          right: showFloatingRightToggle
                            ? 'var(--window-controls-width)'
                            : '0.5rem',
                          WebkitAppRegion: 'no-drag'
                        } as React.CSSProperties
                      }
                    >
                      {showFloatingRightToggle ? <RightSidebarToggle /> : null}
                    </div>
                  )}
                  <div ref={pageColumnRef} className="flex flex-1 min-w-0 min-h-0 flex-col">
                    {layout.shouldMountTerminalWorkbench ? (
                      <TerminalWorkbenchContainer isVisible={layout.terminalWorkbenchVisible}>
                        <Suspense fallback={null}>
                          <RecoverableRenderErrorBoundary
                            boundaryId="terminal.workbench"
                            surface="terminal-workbench"
                            resetKey="terminal"
                            title={t(
                              'auto.App.5a9519aef0',
                              'The workspace workbench hit an error.'
                            )}
                            description={t(
                              'auto.App.98d4ea2823',
                              'Terminal, browser, or editor rendering failed in this workspace. Retry to remount it.'
                            )}
                          >
                            <Terminal />
                          </RecoverableRenderErrorBoundary>
                        </Suspense>
                      </TerminalWorkbenchContainer>
                    ) : null}
                    <Suspense fallback={null}>
                      <RecoverableRenderErrorBoundary
                        boundaryId={`page.${layout.activeView}`}
                        surface="page"
                        resetKey={layout.activeView}
                        title={t('auto.App.b7a714db1e', 'This page hit an error.')}
                        description={t(
                          'auto.App.03a14f6b5b',
                          'Retry the page or navigate to another Tavro surface.'
                        )}
                      >
                        <ActivePage layout={layout} />
                      </RecoverableRenderErrorBoundary>
                    </Suspense>
                  </div>
                  {floatingWorkspace.showToggleButton && !capturingPluginShot ? (
                    <MemoFloatingTerminalToggleButton
                      open={floatingWorkspace.open}
                      onToggle={toggleFloatingWorkspace}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          </div>
          {/* Retain the shell for stable layout while heavy panels disconnect; tasks can unmount it. */}
          {layout.showRightSidebarControls ? (
            <RecoverableRenderErrorBoundary
              boundaryId="right-sidebar"
              surface="right-sidebar"
              resetKey={
                layout.rightSidebarTab === 'explorer'
                  ? `${layout.rightSidebarTab}:${layout.rightSidebarExplorerView}`
                  : layout.rightSidebarTab
              }
              title={t('auto.App.ed6b168d00', 'The right sidebar hit an error.')}
              description={t(
                'auto.App.8d1e160ed1',
                'Retry the sidebar or switch tabs to reload this surface.'
              )}
            >
              <RightSidebar footer={statusBarDockedInRightSidebar ? statusBarNode : null} />
            </RecoverableRenderErrorBoundary>
          ) : null}
        </div>
        <Suspense fallback={null}>
          {hasCodeSession ? <CodeModeHost layout={layout} /> : null}
        </Suspense>
        <GitPipelinePreviewHost />
      </div>
    </RecoverableRenderErrorBoundary>
  )
}
