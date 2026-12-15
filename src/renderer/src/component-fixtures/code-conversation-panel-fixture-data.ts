import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { mascotAvatar } from '../../../shared/bot-avatar'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import type { AppState } from '@/store/types'
import type { AgentStatusEntry } from '../../../shared/agent-status/contracts/agent-status-types'
import type { Bot } from '../../../shared/bot-types'
import type { Repo } from '../../../shared/repository/repo-types'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'
import {
  folderWorkspaceKey,
  worktreeWorkspaceKey
} from '../../../shared/workspace/identity/workspace-scope'

const NOW = 1_800_000_000_000
const MIN = 60_000
export const GROUP_ID = 'fixture-home-group'
export const BOT: Bot = {
  id: 'fixture-bot',
  name: 'rust 迁移',
  hostId: 'local',
  folder: 'rust',
  folderWorkspaceId: 'fw-rust',
  agent: 'codex',
  avatar: mascotAvatar('G1'),
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: 'fixture-home-session',
  createdAt: 1,
  updatedAt: 1
}
const HOME = makeFolderWorkspace({
  id: BOT.folderWorkspaceId,
  name: BOT.name,
  folderPath: '/Users/dragonfly/.tavro/bots/rust'
})
export const HOME_KEY = folderWorkspaceKey(HOME.id)
type BotChatTab = Tab & { contentType: 'agent-session' }
const REPO: Repo = {
  id: 'repo-tavro',
  path: '/tmp/Tavro',
  displayName: 'Tavro',
  badgeColor: '',
  addedAt: 1,
  executionHostId: 'local'
}

const TASK_TITLES = [
  '修复窄侧栏头部文字重叠',
  '精简顶部壳层与会话标签条',
  '优化派发列表可读性',
  '补充明暗主题布局验证',
  'ui-toast-notification-polish',
  'perf-model-picker-instant-open',
  'feat-bot-worker-quota-fallback-picker',
  'ui-bot-worker-identity-labels',
  'ui-queued-tray-and-pet-drop',
  'ui-thinking-timeline-polish',
  'perf-renderer-gpu-idle-spin',
  'feat-worker-display-and-mention-reuse',
  'fix-session-context-menu',
  'fix-hidden-duplicate-project',
  'fix-sidebar-account-switch-sync',
  'fix-api-provider-shows-account-email',
  'fix-check-update-no-response',
  'perf-memory-footprint-optimization',
  'fix-network-monitor-capture-muyu',
  'feat-cross-cli-api-provider',
  'ui-codex-brand-row',
  'fix-relaunch-recovery-loop-guard',
  'docs-timecode-session-panel',
  'feat-openidea-editor-tabs'
]
export const AGENTS = ['codex', 'claude', 'antigravity'] as const
export const MODELS = ['gpt-6.3-astra', 'claude-opus-5', 'gemini-4-neon']
export const EFFORTS = ['max', 'high', 'medium']
const DISPATCH_PREAMBLE = `You are working inside Tavro, a multi-agent IDE. You are a dispatched worker.
Your coordinator receives mail you send with no recipient.
Your task ID is: task-{index}

=== CLI COMMANDS ===

\`\`\`sh
tavro orchestration check --terminal term_{index}
tavro orchestration send --from tavro_session_id:fixture --type worker_done --task-id task_{index}
\`\`\`

=== TASK ===
# {title}
修复窄侧栏头部文字重叠并精简顶部壳层，补充明暗主题截图与布局重叠断言。`

function dispatchPrompt(index: number, title: string): string {
  return DISPATCH_PREAMBLE.replaceAll('{index}', String(index)).replaceAll('{title}', title)
}

const worktrees = TASK_TITLES.map((title, index) =>
  makeWorktree({
    id: `wt-${index}`,
    repoId: REPO.id,
    path: `/tmp/Tavro-wt-${index}`,
    branch: `worker-${index}`,
    displayName: title,
    hostId: 'local',
    lastActivityAt: NOW - index * MIN
  })
)

const workerTabs: Record<string, Tab[]> = {}
worktrees.forEach((worktree, index) => {
  workerTabs[worktree.id] = [
    {
      id: `worker-tab-${index}`,
      entityId: `session-${index}`,
      worktreeId: worktree.id,
      executionHostId: 'local',
      groupId: `worker-group-${index}`,
      contentType: 'agent-session',
      agentSessionAgent: AGENTS[index % AGENTS.length],
      label: worktree.displayName ?? worktree.branch,
      customLabel: null,
      color: null,
      sortOrder: 0,
      createdAt: 1,
      isPinned: false
    }
  ]
})

export const homeTab: BotChatTab = {
  id: 'home-tab',
  entityId: BOT.chatSessionId!,
  worktreeId: HOME_KEY,
  executionHostId: 'local',
  groupId: GROUP_ID,
  contentType: 'agent-session',
  agentSessionAgent: 'codex',
  label: 'Home',
  customLabel: 'Home',
  color: null,
  sortOrder: 0,
  createdAt: 1,
  isPinned: true
}
export const sideTab: BotChatTab = {
  id: 'side-tab',
  entityId: 'fixture-side-session',
  worktreeId: HOME_KEY,
  executionHostId: 'local',
  groupId: GROUP_ID,
  contentType: 'agent-session',
  agentSessionAgent: 'codex',
  label: 'Took over /Users/dragonfly/.tavro/bots/rust',
  customLabel: null,
  color: null,
  sortOrder: 1,
  createdAt: 2,
  isPinned: false
}

function statusEntry(index: number, worktreeId: string, title: string): AgentStatusEntry {
  const agentType = AGENTS[index % AGENTS.length]
  const model = MODELS[index % MODELS.length]
  const running = index <= 4
  const needsYou = index === 0
  return {
    paneKey: `pane-${index}`,
    worktreeId,
    agentType,
    model,
    state: needsYou ? 'blocked' : running ? 'working' : 'done',
    prompt: dispatchPrompt(index, title),
    updatedAt: NOW - index * MIN,
    stateStartedAt: NOW - (index + 2) * MIN,
    stateHistory: [],
    ...(running
      ? {
          toolName: 'Bash',
          toolInput: index === 1 ? 'pnpm check:changed' : 'git status --short',
          lastAssistantMessage: ''
        }
      : {
          lastAssistantMessage:
            index === 5
              ? '已修复两处样式覆盖并补齐布局重叠断言。'
              : '已固定上游提交并完成本地验证，等待合并。'
        })
  }
}

const LEAD_ROWS = 12
const entriesByPane = new Map<string, AgentStatusEntry>()
const rootByWorktree = new Map<string, string>()
const summaryByWorktree = new Map<string, Record<string, unknown>>()
const statusByWorktree = new Map<string, 'permission' | 'working' | 'done'>()

worktrees.forEach((worktree, index) => {
  const status = index === 0 ? 'permission' : index <= 4 ? 'working' : 'done'
  statusByWorktree.set(worktree.id, status)
  summaryByWorktree.set(worktree.id, {
    hasPermission: status === 'permission',
    hasLiveWorking: status === 'working',
    hasLiveMonitoring: false,
    hasFailed: false,
    hasInterrupted: false,
    hasUnconfirmed: false,
    hasLiveDone: status === 'done',
    agentStatusPaneIdsByTabId: {},
    stalePaneIdsByTabId: {}
  })
  if (index < LEAD_ROWS) {
    const entry = statusEntry(index, worktree.id, worktree.displayName ?? 'worker')
    entriesByPane.set(entry.paneKey, entry)
    rootByWorktree.set(worktree.id, entry.paneKey)
  }
})

function acceptedStatusStub(): AppState['agentStatusByPaneKey'] {
  const rows = new Map(entriesByPane)
  const noop = (): void => {}
  const projection = {
    prepare: () => noop,
    notify: noop,
    display: {
      roots: (owner: string) => {
        const root = rootByWorktree.get(owner)
        return root ? [root] : []
      }
    },
    row: (key: string) => {
      const entry = entriesByPane.get(key)
      return entry
        ? { entry, agentType: entry.agentType, startedAt: entry.stateStartedAt }
        : undefined
    },
    revision: (owner: string) => statusByWorktree.get(owner)?.length ?? 0,
    entries: (owner: string) => {
      const root = rootByWorktree.get(owner)
      const entry = root ? entriesByPane.get(root) : undefined
      return entry ? [entry] : []
    },
    summary: (owner: string) => summaryByWorktree.get(owner) ?? undefined
  }
  const accepted = Object.assign(rows, {
    projection,
    sharesOwner: () => true,
    refreshKeys: [],
    prepare: () => noop,
    changes: () => [],
    replace: () => accepted,
    capture: () => accepted,
    refresh: () => accepted,
    subscribe: () => noop,
    subscribeChanges: () => noop,
    keysForTab: () => [],
    stagedKeys: () => []
  })
  return accepted as unknown as AppState['agentStatusByPaneKey']
}

export const STORE: Partial<AppState> = {
  workspaceSessionReady: true,
  activeWorktreeId: HOME_KEY,
  activeGroupIdByWorktree: { [HOME_KEY]: GROUP_ID },
  repos: [REPO],
  folderWorkspaces: [HOME],
  worktreesByRepo: { [REPO.id]: worktrees },
  workspaceLineageByChildKey: Object.fromEntries(
    worktrees.map((worktree) => [
      worktreeWorkspaceKey(worktree.id),
      {
        childWorkspaceKey: worktreeWorkspaceKey(worktree.id),
        parentWorkspaceKey: folderWorkspaceKey(HOME.id),
        origin: 'orchestration' as const,
        capture: { source: 'orchestration-context' as const, confidence: 'explicit' as const },
        createdAt: 1
      }
    ])
  ),
  unifiedTabsByWorktree: { [HOME_KEY]: [homeTab, sideTab], ...workerTabs },
  groupsByWorktree: {
    [HOME_KEY]: [
      {
        id: GROUP_ID,
        worktreeId: HOME_KEY,
        activeTabId: homeTab.id,
        tabOrder: [homeTab.id, sideTab.id]
      }
    ]
  },
  layoutByWorktree: { [HOME_KEY]: { type: 'leaf', groupId: GROUP_ID } },
  agentStatusByPaneKey: acceptedStatusStub()
}
