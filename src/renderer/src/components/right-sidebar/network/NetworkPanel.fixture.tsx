import type { NetworkEntry, NetworkScope } from '../../../../../shared/network/managed-network'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { stubBots } from '../../../component-fixtures/fixture-bots'
import { useAppStore } from '@/store'
import { setRendererUiLanguage } from '@/i18n/i18n'
import {
  readNativeChatDraftCache,
  writeNativeChatDraftCache
} from '@/components/native-chat/drafts/native-chat-draft-views'
import { structuredAgentSessionDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'
import { ManagedNetworkConnections } from '@/components/settings/advanced/network/ManagedNetworkConnections'
import { StatusBarSurface } from '@/components/status-bar/StatusBarSurface'
import RightSidebar from '../RightSidebar'
import { NetworkPanelContent } from './NetworkPanel'
import { useNetworkConnectionDraft } from './use-network-connection-draft'

const STARTED_AT = Date.parse('2026-12-01T08:06:32Z')
const WORKSPACE = 'network-fixture'
const SESSION = 'network-fixture-session'
const DRAFT_SCOPE = structuredAgentSessionDraftScopeKey(SESSION)
const ORIGINAL_DRAFT = '已有草稿，保留这段内容。'
const TAB: Tab = {
  id: `agent-session:${SESSION}`,
  entityId: SESSION,
  groupId: 'network-fixture-group',
  worktreeId: WORKSPACE,
  contentType: 'agent-session',
  agentSessionAgent: 'codex',
  label: 'Network investigation',
  customLabel: null,
  color: null,
  sortOrder: 0,
  createdAt: STARTED_AT
}

const ENTRIES: NetworkEntry[] = [
  {
    id: 'proxy',
    host: 'api.anthropic.com',
    port: '443',
    protocol: 'CONNECT',
    source: 'claude',
    state: 'completed',
    route: 'proxy',
    proxyEndpoint: 'http://127.0.0.1:7897',
    routeEvidence: 'connection',
    startedAt: STARTED_AT,
    endedAt: STARTED_AT + 14_500,
    bytesSent: 2_048,
    bytesReceived: 49_152
  },
  {
    id: 'session',
    host: 'chatgpt.com',
    port: '443',
    protocol: 'HTTPS',
    source: 'app',
    state: 'completed',
    route: 'proxy',
    proxyEndpoint: 'PROXY 127.0.0.1:7890',
    routeEvidence: 'session',
    startedAt: STARTED_AT + 1_000,
    endedAt: STARTED_AT + 1_750,
    bytesSent: null,
    bytesReceived: null
  },
  {
    id: 'direct',
    host: 'long-regional-endpoint.research.example.test',
    port: '443',
    protocol: 'TCP',
    source: 'executor',
    state: 'completed',
    route: 'direct',
    routeEvidence: 'connection',
    startedAt: STARTED_AT + 2_000,
    endedAt: STARTED_AT + 4_000,
    bytesSent: 1_024,
    bytesReceived: 8_192
  },
  {
    id: 'unknown',
    host: 'unknown-route.example.test',
    port: '443',
    protocol: 'HTTPS',
    source: 'browser',
    state: 'completed',
    route: null,
    routeError: 'Proxy resolution failed: net::ERR_FAILED',
    startedAt: STARTED_AT + 3_000,
    endedAt: STARTED_AT + 3_250,
    bytesSent: null,
    bytesReceived: null
  },
  {
    id: 'cache',
    host: 'static.example.test',
    port: '443',
    protocol: 'HTTPS',
    source: 'browser',
    state: 'completed',
    route: 'proxy',
    proxyEndpoint: 'PROXY should-not-appear.example.test:7890',
    routeEvidence: 'session',
    fromCache: true,
    startedAt: STARTED_AT + 4_000,
    endedAt: STARTED_AT + 4_100,
    bytesSent: null,
    bytesReceived: null
  },
  {
    id: 'candidates',
    host: 'api.multiple-routes.example.test',
    port: '443',
    protocol: 'HTTPS',
    source: 'app',
    state: 'completed',
    route: null,
    routeEvidence: 'session',
    routeCandidates: ['PROXY primary-proxy.with-a-long-name.example.test:7890', 'DIRECT'],
    startedAt: STARTED_AT + 5_000,
    endedAt: STARTED_AT + 5_250,
    bytesSent: null,
    bytesReceived: null
  },
  {
    id: 'blocked',
    host: 'blocked.example.test',
    port: '443',
    protocol: 'CONNECT',
    source: 'executor',
    state: 'blocked',
    route: 'blocked',
    startedAt: STARTED_AT + 6_000,
    endedAt: STARTED_AT + 6_002,
    bytesSent: 0,
    bytesReceived: 0,
    error: 'Blocked by the configured host rule'
  },
  {
    id: 'failed',
    host: 'unreachable.example.test',
    port: '443',
    protocol: 'CONNECT',
    source: 'claude',
    state: 'failed',
    route: 'proxy',
    proxyEndpoint: 'http://127.0.0.1:7897',
    routeEvidence: 'connection',
    startedAt: STARTED_AT + 7_000,
    endedAt: STARTED_AT + 8_100,
    bytesSent: 0,
    bytesReceived: 0,
    error: 'connect ECONNREFUSED 127.0.0.1:7897'
  }
]

function setupChat(): void {
  useAppStore.setState((state) => ({
    activeWorktreeId: WORKSPACE,
    activeView: 'terminal',
    unifiedTabsByWorktree: { [WORKSPACE]: [TAB] },
    getActiveTab: () => TAB,
    settings: state.settings && { ...state.settings, uiLanguage: 'zh' }
  }))
  writeNativeChatDraftCache(DRAFT_SCOPE, ORIGINAL_DRAFT)
}

function FixturePanel({ first = 'proxy' }: { first?: string }): React.JSX.Element {
  const onAskAI = useNetworkConnectionDraft()
  return (
    <div className="-m-4 flex h-[560px]" data-network-fixture>
      <NetworkPanelContent
        onAskAI={onAskAI}
        getConnections={async (scope) => {
          if (scope !== 'managed') {
            throw new Error('The sidebar requested system scope')
          }
          return {
            scope,
            entries: [
              ...ENTRIES.filter((entry) => entry.id === first),
              ...ENTRIES.filter((entry) => entry.id !== first)
            ],
            totalEntries: ENTRIES.length
          }
        }}
      />
    </div>
  )
}

async function ready(frame: HTMLElement, docked = false): Promise<void> {
  await setRendererUiLanguage('zh')
  const deadline = performance.now() + 5_000
  while (
    frame.querySelectorAll('[data-network-entry]').length !== ENTRIES.length ||
    (docked && frame.querySelectorAll('[data-tavro-status-bar] button[aria-label]').length !== 4)
  ) {
    if (performance.now() > deadline) {
      throw new Error('Network fixture did not load')
    }
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
  if (frame.querySelector('[role="tablist"], input')) {
    throw new Error('Sidebar scope tabs or search should not be present')
  }
}

function sidebar(width: number, expanded?: string) {
  return defineFixture({
    width,
    setup: setupChat,
    render: () => <FixturePanel first={expanded} />,
    interact: async (frame) => {
      await ready(frame)
      if (expanded) {
        frame
          .querySelector<HTMLButtonElement>(
            `[data-network-entry="${expanded}"] [data-slot="collapsible-trigger"]`
          )
          ?.click()
        await new Promise((resolve) => requestAnimationFrame(resolve))
      }
    }
  })
}

export const sidebar349 = sidebar(349)
export const sidebar280 = sidebar(280)
export const proxy349 = sidebar(349, 'proxy')
export const proxy280 = sidebar(280, 'proxy')
export const resolution349 = sidebar(349, 'session')
export const cached280 = sidebar(280, 'cache')
export const unknown280 = sidebar(280, 'unknown')
export const candidates280 = sidebar(280, 'candidates')

export const draft349 = defineFixture({
  ...sidebar(349, 'proxy'),
  interact: async (frame) => {
    await ready(frame)
    frame
      .querySelector<HTMLButtonElement>(
        '[data-network-entry="proxy"] [data-slot="collapsible-trigger"]'
      )
      ?.click()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const ask = [...frame.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
      button.textContent?.includes('问问 AI')
    )
    if (!ask || ask.disabled) {
      throw new Error('The active chat has no draft action')
    }
    ask.click()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const draft = readNativeChatDraftCache(DRAFT_SCOPE)
    if (
      !draft.includes(ORIGINAL_DRAFT) ||
      !draft.includes('api.anthropic.com') ||
      !draft.includes('127.0.0.1:7897')
    ) {
      throw new Error('The connection was not appended to the original draft')
    }
    if (!frame.textContent?.includes('已加入草稿，尚未发送')) {
      throw new Error('Draft acknowledgement is missing')
    }
    frame.dataset.networkDraftVerified = 'true'
  }
})

async function settingsConnections(scope: NetworkScope) {
  const entries =
    scope === 'computer'
      ? [
          ...ENTRIES,
          {
            ...ENTRIES[0]!,
            id: 'no-remote',
            host: '*',
            source: 'system' as const,
            route: null,
            proxyEndpoint: undefined,
            routeEvidence: undefined
          }
        ]
      : ENTRIES
  return { scope, entries, totalEntries: entries.length }
}

export const docked = defineFixture({
  store: {
    rightSidebarOpen: true,
    rightSidebarTab: 'network',
    rightSidebarWidth: 728,
    activityBarPosition: 'top',
    statusBarVisible: true,
    statusBarItems: ['resource-usage', 'ports', 'ssh'],
    sshTargetLabels: new Map([['fixture-host', 'Build Mac']]),
    ensureDetectedAgents: async () => []
  },
  setup: () => {
    setupChat()
    stubBots([])
    Object.assign(window.api.settings, { managedNetwork: { connections: settingsConnections } })
  },
  render: () => (
    <div className="-m-4 flex h-[560px]">
      <RightSidebar footer={<StatusBarSurface floatingTerminalOpen={false} />} />
    </div>
  ),
  interact: (frame) => ready(frame, true)
})

export const settings = defineFixture({
  width: 640,
  setup: () => {
    setupChat()
    const platform = window.api.platform.get()
    window.api.platform.get = () => ({ ...platform, platform: 'darwin' })
  },
  render: () => <ManagedNetworkConnections getConnections={settingsConnections} />,
  interact: async (frame) => {
    await setRendererUiLanguage('zh')
    const deadline = performance.now() + 5_000
    while (!frame.querySelector('[data-network-entry]')) {
      if (performance.now() > deadline) {
        throw new Error('Settings connections did not load')
      }
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
    if (
      !frame.querySelector('[role="tablist"]') ||
      !frame.querySelector('input') ||
      !frame.textContent?.includes('无固定远端地址')
    ) {
      throw new Error('Settings scope, filter or unaddressed-socket group is missing')
    }
  }
})
