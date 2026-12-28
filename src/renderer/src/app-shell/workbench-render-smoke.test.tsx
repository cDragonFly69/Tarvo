// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { forwardRef, useImperativeHandle, useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RecoverableRenderErrorBoundary } from '@/components/error-boundaries/RecoverableRenderErrorBoundary'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { useAppStore } from '@/store'

const smoke = vi.hoisted(() => ({
  ownerWorktreeId: 'wt-1' as string | null,
  bots: [] as Record<string, unknown>[],
  botsEnabled: true
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k })
}))
vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string, opts?: Record<string, unknown>) => {
    if (!d) {
      return _k
    }
    return d.replace(/\{\{(\w+)\}\}/g, (_, key) => String(opts?.[key] ?? ''))
  },
  useIntlLocale: () => 'en',
  getTranslationScopeKey: () => 'default',
  getIntlLocale: () => 'en'
}))
vi.mock('@/lib/bot-catalog', () => ({
  useBots: () => smoke.bots,
  useBotsEnabled: () => smoke.botsEnabled,
  readBots: () => smoke.bots,
  readBotsEnabled: () => smoke.botsEnabled
}))
vi.mock('@/runtime/native-chat/requests/structured-agent-session-call', () => ({
  callStructuredAgentSession: vi.fn()
}))
vi.mock('@/runtime/native-chat/requests/structured-agent-session-subscriptions', () => ({
  subscribeStructuredAgentSessionStatus: async () => ({ unsubscribe: () => {} })
}))
vi.mock('@/components/native-chat/session/structured/use-structured-agent-session', () => ({
  useStructuredAgentSession: () => ({
    contextClear: { clearing: false, clears: 0 },
    journalItems: [],
    messages: [
      {
        id: 'message-1',
        role: 'assistant',
        timestamp: 1,
        blocks: [{ type: 'text', text: 'hello' }]
      }
    ],
    status: 'ready',
    error: null,
    readRefusal: undefined,
    hasOlder: false,
    readCurrent: false,
    loadingOlder: false,
    olderHistoryGeneration: 0,
    loadOlder: vi.fn(),
    prompts: [],
    pending: [],
    submissions: [],
    send: vi.fn(() => true),
    isWorking: false,
    sendOut: false,
    backgroundTasks: {
      show: false,
      isMonitoring: false,
      tasks: [],
      settledTasks: [],
      supportsStop: false,
      offersStopAll: true
    },
    turnId: null,
    commandRefusalCauses: {
      working: false,
      prompt: false,
      background: false,
      sending: false,
      retry: false
    },
    epoch: 'epoch-1',
    rewind: { surface: undefined },
    canStop: false,
    queueSendsNext: false,
    unavailable: null,
    stopPressed: false,
    sendsQueue: false,
    stop: vi.fn(),
    queuedMessages: {
      cards: [],
      steer: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
      edit: vi.fn(async () => {}),
      pending: () => null,
      queuePending: null,
      steerHead: vi.fn(() => false),
      isWorking: false
    },
    threadGoal: null,
    cancel: vi.fn(),
    stopBackgroundTask: vi.fn(),
    respond: vi.fn(),
    optionSnapshot: [],
    optionSurface: {
      getSnapshot: () => [],
      setOption: vi.fn(),
      invokeAction: vi.fn(),
      subscribe: () => () => {}
    },
    setStructuredOption: vi.fn()
  })
}))
vi.mock('@/lib/agent-session/launch/structured-agent-session-launch', () => ({
  retryStructuredAgentSessionLaunch: vi.fn(),
  relaunchFailedStructuredAgentSessionForMessage: vi.fn(),
  getStructuredAgentSessionLaunchLifecycle: () => null,
  getStructuredAgentSessionLaunchResumes: () => false,
  useStructuredAgentSessionLaunchSelection: () => null,
  useStructuredAgentSessionLaunchLifecycle: () => null,
  useStructuredAgentSessionLaunchFailure: () => undefined
}))
vi.mock('@/lib/agent-session/launch/structured-agent-session-launch-message', () => ({
  relaunchFailedStructuredAgentSessionWithMessage: () => null,
  sendMessageToStartingStructuredAgentSession: () => null
}))
vi.mock('@/lib/agent-session/launch/structured-agent-session-launch-registry', () => ({
  retryStructuredAgentSessionLaunch: vi.fn(),
  relaunchFailedStructuredAgentSessionForMessage: vi.fn(),
  getStructuredAgentSessionLaunchLifecycle: () => null,
  getStructuredAgentSessionLaunchOwner: () => null,
  getStructuredAgentSessionLaunchFailure: () => undefined,
  useStructuredAgentSessionLaunchSelection: () => null,
  useStructuredAgentSessionLaunchLifecycle: () => null,
  useStructuredAgentSessionLaunchFailure: () => undefined
}))
vi.mock('@/lib/agent-session/launch/structured-agent-session-launch-options', () => ({
  useStructuredAgentSessionLaunchSelection: () => null,
  getStructuredAgentSessionLaunchSelection: () => null,
  initialStructuredLaunchSelection: () => ({}),
  relaunchFailedStructuredAgentSessionWithMessage: () => null,
  sendMessageToStartingStructuredAgentSession: () => null
}))
vi.mock('@/components/native-chat/appearance/use-native-chat-font-size', () => ({
  useNativeChatFontSize: () => undefined
}))
vi.mock('@/components/native-chat/links/actions/use-native-chat-file-link-context', () => ({
  useNativeChatFileLinkContext: () => ({
    worktreeId: smoke.ownerWorktreeId ?? 'wt-1',
    worktreePath: '/repo',
    runtimeEnvironmentId: null
  })
}))
vi.mock('@/components/native-chat/pane/ownership/use-native-chat-tab-owner', () => ({
  useNativeChatTabOwnerWorktreeId: () => smoke.ownerWorktreeId
}))
vi.mock('@/components/native-chat/links/actions/use-native-chat-file-link-click', () => ({
  useNativeChatFileLinkClick: () => undefined
}))
vi.mock('@/components/native-chat/NativeChatMessageList', () => ({
  NativeChatMessageList: forwardRef((_props, ref) => {
    useImperativeHandle(ref, () => ({
      revealLatest: vi.fn(),
      readerAtEnd: () => true,
      revealFindMatch: () => {},
      messageCopyText: () => null
    }))
    return <div data-testid="message-list" />
  })
}))
vi.mock('@/components/native-chat/composer/NativeChatComposer', () => ({
  NativeChatComposer: forwardRef((_props, ref) => {
    const fieldRef = useRef<HTMLTextAreaElement>(null)
    useImperativeHandle(ref, () => ({
      focus: () => true,
      insertTypedText: () => true,
      appendText: () => {},
      acceptsText: () => true,
      handlePasteEvent: vi.fn(),
      pasteFromClipboard: vi.fn(),
      contains: () => false
    }))
    return <textarea ref={fieldRef} aria-label="Message" />
  })
}))
vi.mock('@/components/native-chat/host-access/NativeChatEmptyState', () => ({
  NativeChatEmptyState: () => null
}))
vi.mock('@/components/native-chat/prompts/NativeChatApprovalCard', () => ({
  NativeChatApprovalCard: () => <div data-testid="approval" />
}))
vi.mock('@/components/native-chat/prompts/NativeChatQuestionCard', () => ({
  NativeChatQuestionCard: () => <div data-testid="question" />
}))
vi.mock('@/components/code-mode/use-code-project-changes', () => ({
  useCodeProjectChanges: () => {}
}))
vi.mock('@/components/code-mode/project-runtime-operations', () => ({
  projectFiles: () => ({
    request: async (operation: string) => {
      if (operation === 'readDirectory') {
        return { entries: [] }
      }
      if (operation === 'searchText' || operation === 'searchFiles') {
        return { results: [], files: [], truncated: false }
      }
      if (operation === 'stat') {
        return { exists: true, isDirectory: false }
      }
      if (operation === 'readFile') {
        return { content: '', signature: '' }
      }
      return {}
    }
  }),
  projectRequestError: (error: unknown) => ({
    message: error instanceof Error ? error.message : String(error),
    code: 'unavailable'
  })
}))

import { NativeChatStructuredSession } from '@/components/native-chat/NativeChatStructuredSession'
import { SidebarAccountSwitcher } from '@/components/sidebar/chrome/SidebarAccountSwitcher'
import CodeModeHost from '@/components/code-mode/CodeModeHost'
import { useCodeMode } from '@/components/code-mode/code-project-session'

function stubApi(): unknown {
  const make = (path: string): unknown => {
    if (path === 'api.runtime.call') {
      return async ({ method }: { method: string }) => {
        switch (method) {
          case 'bots.chatTree':
            return { ok: true, result: { chats: [], workspaceChats: {} } }
          case 'bots.activity':
            return {
              ok: true,
              result: {
                activity: { workers: [], inProgress: [], completed: [], automations: [], waits: [] }
              }
            }
          case 'bots.items.owner.list':
            return { ok: true, result: { items: [], counts: {}, seenEventId: '' } }
          case 'pairedServerAsks.list':
            return { ok: true, result: { cards: [] } }
          default:
            throw new Error(`Unexpected smoke test RPC ${method}`)
        }
      }
    }
    const resolved = (): unknown => {
      if (path === 'api.ccSwitch.officialModels') {
        return Promise.resolve({ models: [], error: null, nextCheckAt: 0 })
      }
      const name = path.split('.').pop() ?? ''
      return name.startsWith('on') || name.startsWith('subscribe')
        ? () => {}
        : Promise.resolve(null)
    }
    return new Proxy(resolved, {
      apply: resolved,
      get: (_target, prop) => {
        if (prop === 'then' || typeof prop === 'symbol') {
          return undefined
        }
        return make(`${path}.${String(prop)}`)
      }
    })
  }
  return make('api')
}

const WORKTREE = {
  id: 'wt-project',
  repoId: 'repo-1',
  path: '/tmp/repo-1/wt-project',
  name: 'wt-project',
  branch: 'main',
  hostId: 'local',
  isMainWorktree: false,
  isPinned: false,
  lastActivityAt: 1000
}
const BOT_HOME = {
  id: 'fw-bot-home',
  projectGroupId: 'group-bot',
  name: 'Atlas',
  folderPath: '/tmp/bot-atlas',
  executionHostId: 'local',
  linkedTask: null,
  comment: '',
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 1000,
  createdAt: 1000,
  updatedAt: 1000
}
const FOLDER = { ...BOT_HOME, id: 'fw-rust', name: 'rust-folder', folderPath: '/tmp/rust-folder' }
const BOT = {
  id: 'bot-atlas',
  name: 'Atlas',
  hostId: 'local',
  folderWorkspaceId: 'fw-bot-home',
  agent: 'claude',
  chatSessionId: 'sess-bot-home',
  members: [],
  slack: null,
  slackApps: null,
  connectors: [],
  avatar: null,
  wording: null,
  preamble: ''
}

function seedWorkspaceState(): void {
  useAppStore.setState(
    (state) =>
      ({
        ...state,
        repos: [
          {
            id: 'repo-1',
            path: '/tmp/repo-1',
            displayName: 'Repo',
            badgeColor: '#000000',
            addedAt: 1000,
            kind: 'git'
          }
        ],
        worktreesByRepo: { 'repo-1': [WORKTREE] },
        folderWorkspaces: [BOT_HOME, FOLDER]
      }) as unknown as typeof state
  )
}

function captureRenderErrors(): {
  errors: string[]
  windowErrors: unknown[]
  stop: () => void
} {
  const errors: string[] = []
  const windowErrors: unknown[] = []
  const onWindowError = (event: Event): void => {
    windowErrors.push((event as ErrorEvent).error ?? (event as ErrorEvent).message)
  }
  const onRejection = (event: PromiseRejectionEvent): void => {
    windowErrors.push(event.reason)
  }
  window.addEventListener('error', onWindowError)
  window.addEventListener('unhandledrejection', onRejection)
  const spy = vi.spyOn(console, 'error').mockImplementation((...args) => {
    const [format, error] = args as unknown[]
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? '')
    errors.push(`${String(format)} ${detail}`)
  })
  return {
    errors,
    windowErrors,
    stop: () => {
      spy.mockRestore()
      window.removeEventListener('error', onWindowError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }
}

const CHAT_VIEWS = [
  { name: 'Bot Home Chat', owner: 'folder:fw-bot-home', bots: [BOT], sessionId: 'sess-bot-home' },
  { name: 'folder workspace chat', owner: 'folder:fw-rust', bots: [], sessionId: 'sess-folder' },
  { name: 'normal project chat', owner: 'wt-project', bots: [], sessionId: 'sess-project' }
] as const

afterEach(() => {
  cleanup()
})

describe('workbench real-render smoke', () => {
  for (const view of CHAT_VIEWS) {
    it(`mounts ${view.name} without ErrorBoundary or React #185`, () => {
      ;(window as unknown as { api: unknown }).api = stubApi()
      seedWorkspaceState()
      smoke.ownerWorktreeId = view.owner
      smoke.bots = view.bots as unknown as Record<string, unknown>[]
      const captured = captureRenderErrors()
      try {
        const { container } = render(
          <TooltipProvider>
            <RecoverableRenderErrorBoundary
              boundaryId="terminal.workbench"
              surface="terminal-workbench"
              resetKey="terminal"
              title="工作区工作台遇到错误"
              description="Terminal, browser, or editor rendering failed in this workspace."
            >
              <NativeChatStructuredSession
                tabId={`tab-${view.owner}`}
                sessionId={view.sessionId}
                target={{ kind: 'local' }}
                agent="claude"
                isVisible
                isFocusedGroup
              />
            </RecoverableRenderErrorBoundary>
          </TooltipProvider>
        )
        act(() => {})
        const fallbackShown = screen.queryByText('工作区工作台遇到错误') !== null
        expect({
          fallbackShown,
          consoleErrors: captured.errors,
          windowErrors: captured.windowErrors.map(String)
        }).toEqual({ fallbackShown: false, consoleErrors: [], windowErrors: [] })
        expect(container.querySelector('[data-testid="message-list"]')).not.toBeNull()
        expect(container.querySelector('textarea[aria-label="Message"]')).not.toBeNull()
      } finally {
        captured.stop()
      }
    })
  }
})

describe('TCode mode real-render smoke', () => {
  afterEach(() => {
    useCodeMode.setState({
      session: null,
      visible: false,
      conversationsOpen: false,
      dirtyCount: 0,
      dirtyFiles: [],
      latestPath: null
    })
  })

  it('mounts CodeModeHost and sidebar quota controls without ErrorBoundary or React #185', () => {
    ;(window as unknown as { api: unknown }).api = stubApi()
    seedWorkspaceState()
    const session = {
      id: 'code-session-1',
      name: 'repo',
      root: '/tmp/repo-1',
      worktreeId: 'wt-project',
      executionHostId: 'local',
      source: 'workspace',
      context: { target: { kind: 'local' }, connectionId: null, worktreeId: 'wt-project' },
      assertCurrent: () => {}
    } as const
    useCodeMode.setState({ session: session as never, visible: true, conversationsOpen: true })
    const captured = captureRenderErrors()
    try {
      const { container } = render(
        <TooltipProvider>
          <ConfirmationDialogProvider>
            <RecoverableRenderErrorBoundary
              boundaryId="terminal.workbench"
              surface="terminal-workbench"
              resetKey="terminal"
              title="工作区工作台遇到错误"
              description="Terminal, browser, or editor rendering failed in this workspace."
            >
              <SidebarAccountSwitcher />
              <CodeModeHost layout={{ activeView: 'terminal' } as never} />
            </RecoverableRenderErrorBoundary>
          </ConfirmationDialogProvider>
        </TooltipProvider>
      )
      act(() => {})
      const fallbackShown = screen.queryByText('工作区工作台遇到错误') !== null
      expect({
        fallbackShown,
        consoleErrors: captured.errors,
        windowErrors: captured.windowErrors.map(String)
      }).toEqual({ fallbackShown: false, consoleErrors: [], windowErrors: [] })
      expect(container.querySelector('[data-openidea]')).not.toBeNull()
    } finally {
      captured.stop()
    }
  })
})
