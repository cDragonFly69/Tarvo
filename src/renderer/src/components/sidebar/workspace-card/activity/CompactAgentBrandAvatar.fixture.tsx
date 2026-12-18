import { Folder } from 'lucide-react'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../../shared/tavro-profiles/constants'
import type { AgentDotState } from '@/components/agent/status/AgentStateDot'
import { TooltipProvider } from '@/components/ui/tooltip'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { structuredAgentSessionPaneKey } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import { formatAgentTypeLabel } from '../../../../../../shared/agent-status/presentation/agent-type-label'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import WorktreeCard from '../surface/WorktreeCard'
import { useAppStore } from '@/store'
import { seedWorkspaces } from '../../worktree-card-slot-fixture-seeds'
import { seedWorktreeAgentExpansionStateForTests } from './worktree-card-agents-expansion-state'
import WorktreeCardAgents from './WorktreeCardAgents'
import {
  CompactAgentBranchSubtitle,
  CompactAgentBrandAvatar,
  CompactAgentStatusPill
} from './CompactAgentBrandAvatar'

type RowSpec = {
  id: string
  agentType: string
  title: string
  branch?: string
  state: AgentDotState
  unread?: boolean
  reviewReady?: boolean
  hasDraft?: boolean
  draftPreview?: string
  shortTime?: string
  highlighted?: boolean
}

const ROWS: readonly RowSpec[] = [
  {
    id: 'working',
    agentType: 'codex',
    title: '重构侧边栏渐进折叠与状态标识',
    branch: 'dragonfly/turban',
    state: 'working',
    shortTime: '1m',
    highlighted: true
  },
  {
    id: 'permission',
    agentType: 'claude',
    title: '执行数据库迁移前请求写入权限',
    branch: 'feat/schema-v4',
    state: 'permission',
    shortTime: '3m'
  },
  {
    id: 'waiting',
    agentType: 'antigravity',
    title: '核对 Antigravity 品牌图标透明底显示',
    state: 'waiting',
    shortTime: '5m'
  },
  {
    id: 'waiting-codex',
    agentType: 'codex',
    title: '确认发布版本号与回滚策略',
    state: 'waiting',
    shortTime: '6m'
  },
  {
    id: 'done-unread',
    agentType: 'claude',
    title: '补全 T3 Code 用量弹窗与配额限制',
    state: 'done',
    unread: true,
    shortTime: '8m'
  },
  {
    id: 'done-unread-draft',
    agentType: 'codex',
    title: '排查工作区切换后草稿恢复状态',
    state: 'done',
    unread: true,
    hasDraft: true,
    draftPreview: '把未读圆点和草稿铅笔并排显示',
    shortTime: '11m'
  },
  {
    id: 'draft-only',
    agentType: 'claude',
    title: '重构登录态头像刷新逻辑',
    state: 'done',
    unread: false,
    hasDraft: true,
    draftPreview: '确认 GitHub OAuth 刷新失败时的回退方案',
    shortTime: '14m'
  },
  {
    id: 'review',
    agentType: 'codex',
    title: '验证 ARM64 签名脚本优化方案',
    branch: 'fix/mac-sign',
    state: 'done',
    reviewReady: true,
    shortTime: '15m'
  },
  {
    id: 'failed',
    agentType: 'codex',
    title: '构建旧版原生扩展模块',
    state: 'failed',
    shortTime: '41m'
  },
  {
    id: 'done-read',
    agentType: 'claude',
    title: '优化发送与暂停按钮视觉样式',
    state: 'done',
    unread: false,
    shortTime: '2h'
  },
  {
    id: 'interrupted',
    agentType: 'codex',
    title: '全量回归扫描任务',
    state: 'interrupted',
    shortTime: '5h'
  },
  {
    id: 'idle',
    agentType: 'claude',
    title: '历史架构调研笔记',
    state: 'idle',
    shortTime: '1d'
  }
]

export const allStates = defineFixture({
  width: 320,
  store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' } },
  render: () => (
    <div className="space-y-1 bg-worktree-sidebar p-3 text-worktree-sidebar-foreground">
      {ROWS.map((row) => (
        <div
          key={row.id}
          className={`flex min-h-8 gap-2 rounded-md px-2 py-1.5 text-[13px] leading-5 ${
            row.branch ? 'items-start' : 'items-center'
          } ${row.highlighted ? 'bg-worktree-sidebar-accent' : ''}`}
        >
          <span className={row.branch ? 'pt-0.5' : undefined}>
            <CompactAgentBrandAvatar
              agentType={row.agentType}
              state={row.state}
              unread={row.unread}
              reviewReady={row.reviewReady}
            />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={`min-w-0 flex-1 truncate ${
                  row.unread || row.state === 'permission' || row.state === 'waiting'
                    ? 'font-semibold text-foreground'
                    : row.highlighted
                      ? 'font-normal text-foreground'
                      : 'font-normal text-foreground/85'
                }`}
              >
                {row.title}
              </span>
              <CompactAgentStatusPill
                state={row.state}
                unread={row.unread}
                reviewReady={row.reviewReady}
                hasDraft={row.hasDraft}
                draftPreview={row.draftPreview}
                shortTime={row.shortTime}
                highlighted={row.highlighted}
              />
            </span>
            {row.branch ? <CompactAgentBranchSubtitle branch={row.branch} /> : null}
          </span>
        </div>
      ))}
    </div>
  )
})

const MATRIX_BRANDS = ['codex', 'claude', 'antigravity', 'unknown'] as const

const MATRIX_SURFACES = [
  { id: 'default', label: '默认', rowClassName: '' },
  {
    id: 'hover',
    label: 'Hover（worktree-sidebar-accent）',
    rowClassName: 'bg-worktree-sidebar-accent'
  },
  {
    id: 'selected',
    label: '选中（worktree-sidebar-accent）',
    rowClassName: 'bg-worktree-sidebar-accent'
  },
  { id: 'accent', label: 'bg-accent 高亮', rowClassName: 'bg-accent' }
] as const

export const brandMatrix = defineFixture({
  width: 300,
  store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' } },
  render: () => (
    <div className="space-y-3 bg-worktree-sidebar p-3 text-worktree-sidebar-foreground">
      {MATRIX_SURFACES.map((surface) => (
        <section key={surface.id} data-brand-surface={surface.id}>
          <div className="mb-1 px-1 text-[11px] leading-4 text-muted-foreground">
            {surface.label}
          </div>
          <div className="space-y-0.5">
            {MATRIX_BRANDS.map((agentType) => (
              <div
                key={agentType}
                data-brand-row={agentType}
                className={`flex min-h-8 items-center gap-2 rounded-md px-2 py-1 text-[13px] leading-5 text-muted-foreground ${surface.rowClassName}`}
              >
                <CompactAgentBrandAvatar agentType={agentType} state="idle" />
                <span className="min-w-0 flex-1 truncate text-foreground/85">
                  {formatAgentTypeLabel(agentType)}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground/60">2m</span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
})

const FIXTURE_NOW = Date.now()
const COMPACT_SUMMARY_WORKTREE_ID = 'fixture-compact-summary'

export const compactSummary = defineFixture({
  width: 300,
  store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' } },
  setup: () => {
    seedWorkspaces(
      [
        {
          id: COMPACT_SUMMARY_WORKTREE_ID,
          name: 'brand-row',
          agents: [
            {
              agentType: 'codex',
              state: 'working',
              minutesAgo: 1,
              prompt: 'Continue sidebar refactor'
            },
            {
              agentType: 'claude',
              state: 'working',
              minutesAgo: 2,
              prompt: 'Check type errors'
            },
            {
              agentType: 'antigravity',
              state: 'done',
              minutesAgo: 4,
              prompt: 'Verify transparent icons'
            },
            { agentType: 'codex', state: 'done', minutesAgo: 9, prompt: 'Review patch' }
          ]
        }
      ],
      FIXTURE_NOW
    )
    useAppStore.setState({ agentActivityDisplayMode: 'compact' })
    seedWorktreeAgentExpansionStateForTests(COMPACT_SUMMARY_WORKTREE_ID, {
      expandedLineageParents: new Set(),
      expandedIdleChildGroups: new Set(),
      compactRootListExpanded: false
    })
  },
  render: () => (
    <TooltipProvider>
      <div className="bg-worktree-sidebar p-2 text-worktree-sidebar-foreground">
        <WorktreeCardAgents worktreeId={COMPACT_SUMMARY_WORKTREE_ID} />
      </div>
    </TooltipProvider>
  )
})

const KERNEX_REPO = {
  ...TEST_REPO,
  id: 'repo-kernex',
  displayName: 'Kernex',
  path: '/Users/dev/code/Kernex',
  badgeColor: '#22c55e'
}
const KERNEX_MAIN = makeWorktree({
  id: `${KERNEX_REPO.id}::/Users/dev/code/Kernex`,
  repoId: KERNEX_REPO.id,
  path: '/Users/dev/code/Kernex',
  displayName: 'main',
  branch: 'refs/heads/main',
  isMainWorktree: true,
  lastActivityAt: FIXTURE_NOW - 120_000
})
const TAB_IDLE: Tab = {
  id: 'tab-kernex-idle',
  entityId: '11111111-1111-4111-8111-111111111101',
  contentType: 'agent-session',
  agentSessionAgent: 'codex',
  worktreeId: KERNEX_MAIN.id,
  groupId: 'grp-kernex',
  executionHostId: 'local',
  label: 'Codex Chat',
  customLabel: null,
  color: null,
  sortOrder: 0,
  createdAt: FIXTURE_NOW - 12 * 3_600_000
}
const TAB_WORKING: Tab = {
  id: 'tab-kernex-working',
  entityId: '11111111-1111-4111-8111-111111111102',
  contentType: 'agent-session',
  agentSessionAgent: 'codex',
  worktreeId: KERNEX_MAIN.id,
  groupId: 'grp-kernex',
  executionHostId: 'local',
  label: '你好',
  customLabel: '你好',
  color: null,
  sortOrder: 1,
  createdAt: FIXTURE_NOW - 2 * 3_600_000
}
const PANE_IDLE = structuredAgentSessionPaneKey(TAB_IDLE.id, TAB_IDLE.entityId)
const PANE_WORKING = structuredAgentSessionPaneKey(TAB_WORKING.id, TAB_WORKING.entityId)

export const multiSessionTree = defineFixture({
  width: 310,
  store: {
    settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' },
    repos: [KERNEX_REPO],
    worktreesByRepo: { [KERNEX_REPO.id]: [KERNEX_MAIN] },
    activeWorktreeId: KERNEX_MAIN.id,
    activeTabId: TAB_WORKING.id,
    agentActivityDisplayMode: 'compact',
    acknowledgedAgentsByPaneKey: { [PANE_IDLE]: FIXTURE_NOW },
    unifiedTabsByWorktree: { [KERNEX_MAIN.id]: [TAB_IDLE, TAB_WORKING] },
    agentStatusByPaneKey: acceptedAgentStatuses([
      [
        PANE_IDLE,
        {
          paneKey: PANE_IDLE,
          worktreeId: KERNEX_MAIN.id,
          agentType: 'codex',
          state: 'done',
          prompt: 'Codex Chat',
          updatedAt: FIXTURE_NOW - 12 * 3_600_000,
          stateStartedAt: FIXTURE_NOW - 12 * 3_600_000,
          stateHistory: []
        }
      ],
      [
        PANE_WORKING,
        {
          paneKey: PANE_WORKING,
          worktreeId: KERNEX_MAIN.id,
          agentType: 'codex',
          state: 'working',
          prompt: '你好',
          updatedAt: FIXTURE_NOW - 10_000,
          stateStartedAt: FIXTURE_NOW - 10_000,
          stateHistory: []
        }
      ]
    ])
  },
  render: () => (
    <TooltipProvider>
      <div className="space-y-1.5 bg-worktree-sidebar p-3 text-worktree-sidebar-foreground">
        <div className="flex items-center gap-2 px-1.5 py-0.5">
          <span className="grid size-5 place-items-center rounded-md border border-emerald-500/35 bg-emerald-500/12 text-emerald-500">
            <Folder className="size-3.5 fill-emerald-500/40" aria-hidden="true" />
          </span>
          <span className="truncate text-[13px] font-semibold text-foreground">
            {KERNEX_REPO.displayName}
          </span>
        </div>
        <WorktreeCard
          worktree={KERNEX_MAIN}
          repo={KERNEX_REPO}
          isActive
          hideRepoBadge
          nativeDragEnabled={false}
        />
      </div>
    </TooltipProvider>
  )
})
