import type { ReactNode } from 'react'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import { createEmptyRateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../shared/worktree/types'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { stubBots } from '@/component-fixtures/fixture-bots'
import { fixtureCos } from '@/component-fixtures/fixture-bot-panel'
import { BotItemCommentBox } from '../bots/items/BotItemCommentBox'
import { makeTestBotItem } from '../../../../shared/bots/bot-item.test-fixture'
import { NativeChatComposer } from '../native-chat/composer/NativeChatComposer'
import SidebarToolbar from '../sidebar/chrome/SidebarToolbar'
import { NativeChatComposerWorkspace } from '../native-chat/composer/controls/NativeChatComposerWorkspace'
import { StatusBarSurface } from './StatusBarSurface'
import { FloatingTerminalToggleButton } from '../floating-terminal/trigger/FloatingTerminalToggleButton'
import { FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEY } from '../floating-terminal/trigger/floating-terminal-trigger-position'

const accountReading: ProviderRateLimits = {
  provider: 'codex',
  status: 'ok',
  session: { usedPercent: 24, windowMinutes: 300, resetsAt: null, resetDescription: null },
  weekly: { usedPercent: 57, windowMinutes: 10080, resetsAt: null, resetDescription: null },
  updatedAt: 1,
  error: null
}

const repo: Repo = {
  id: 'harmony-preview',
  path: '/preview/Tavro',
  displayName: 'Tavro',
  badgeColor: '',
  addedAt: 1,
  kind: 'git',
  executionHostId: 'local'
}

const worktree: Worktree = {
  id: `${repo.id}::${repo.path}`,
  repoId: repo.id,
  hostId: 'local',
  instanceId: 'harmony-preview-instance',
  path: repo.path,
  displayName: 'Tavro',
  branch: 'main',
  head: 'a1b2c3d4e5f6',
  isBare: false,
  isMainWorktree: true,
  comment: '',
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 1
}

function ComposerShell({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="native-chat-appearance flex min-h-0 flex-1 flex-col justify-end bg-chat-pane">
      <div className="native-chat-composer-gutter pt-2 pb-1">
        <div className="relative mx-auto w-full max-w-(--chat-content-max-width)">
          <div className="rounded-2xl border border-chat-composer-border bg-chat-composer-surface p-2 shadow-[0_12px_36px_rgba(0,0,0,0.34),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl">
            <div className="px-2 py-1 text-sm text-chat-foreground-faint">
              给 Codex 发送消息，@ 引用文件，/ 使用指令
            </div>
            <div className="flex items-center gap-2 px-1 pt-1 text-xs text-chat-foreground-faint">
              <span className="text-base leading-none">+</span>
              <span className="font-medium text-chat-foreground">GPT-6</span>
              <span>高</span>
              <span className="ml-auto">默认权限</span>
              <span className="grid size-7 place-items-center rounded-full bg-primary text-sm text-primary-foreground">
                ↑
              </span>
            </div>
          </div>
          {children}
        </div>
      </div>
    </div>
  )
}

function HarmonyBoard({ compact = false }: { compact?: boolean }): React.JSX.Element {
  const rail = compact ? '240px' : '256px'
  const side = compact ? '260px' : '350px'
  return (
    <div
      className="grid h-[360px] overflow-hidden rounded-xl border border-border bg-background"
      style={{ gridTemplateColumns: `${rail} minmax(0, 1fr) ${side}` }}
    >
      <div className="flex min-h-0 flex-col bg-worktree-sidebar">
        <div className="flex-1 p-3 text-xs text-muted-foreground">工作区</div>
        <div className="relative mt-auto shrink-0">
          <SidebarToolbar />
        </div>
      </div>
      <div className="flex min-h-0 min-w-0 flex-col border-x border-border bg-background">
        <ComposerShell>
          <NativeChatComposerWorkspace
            terminalTabId="harmony-preview-tab"
            structuredTransport={{
              worktreeId: worktree.id,
              runtimeEnvironmentId: null,
              turnTelemetry: {
                cacheReadTokens: 24_800,
                cacheHitPercent: 92,
                outputTokens: 684,
                durationMs: 10_000,
                tokensPerSecond: 68.4
              }
            }}
          />
        </ComposerShell>
      </div>
      <div className="flex min-h-0 flex-col bg-sidebar">
        <div className="flex-1 p-3 text-xs text-muted-foreground">概览</div>
        <StatusBarSurface floatingTerminalOpen={false} placement="bottom" />
      </div>
    </div>
  )
}

const settings = {
  ...getDefaultSettings('/home/fixture'),
  machineName: 'MacBook Pro',
  codexManagedAccounts: [
    {
      id: 'codex-linzhou',
      email: '林舟@example.com',
      managedHomePath: '/home/fixture/.codex-linzhou',
      createdAt: 1,
      updatedAt: 1,
      lastAuthenticatedAt: 1
    }
  ],
  activeCodexManagedAccountId: 'codex-linzhou',
  computerAwakeMode: 'auto'
}

const store = {
  settings,
  repos: [repo],
  worktreesByRepo: { [repo.id]: [worktree] },
  unifiedTabsByWorktree: {
    [worktree.id]: [
      {
        id: 'harmony-preview-tab',
        entityId: 'harmony-preview-session',
        contentType: 'agent-session' as const,
        agentSessionAgent: 'codex' as const,
        worktreeId: worktree.id,
        groupId: 'preview',
        executionHostId: 'local' as const,
        label: 'Chat',
        customLabel: null,
        color: null,
        sortOrder: 0,
        createdAt: 1
      }
    ]
  },
  rateLimits: createEmptyRateLimitState({ codex: accountReading }),
  statusBarVisible: true,
  statusBarItems: ['codex', 'resource-usage', 'ports', 'ssh'] as const,
  detectedAgentIds: ['codex'] as const,
  ensureDetectedAgents: async () => ['codex'] as const,
  fetchInactiveCodexAccountUsage: async () => {},
  sshTargetLabels: new Map([['build-mac', 'Build Mac']])
}

async function settleBoard(frame: HTMLElement): Promise<void> {
  const started = Date.now()
  while (Date.now() - started < 2500) {
    const account = frame.querySelector('[data-sidebar-tavro-account-button]')
    const ports = frame.querySelector('[aria-label^="端口"]')
    const gear = frame.querySelector('[data-sidebar-settings-button]')
    if (account && gear && ports) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

export const wide = defineFixture({
  width: 1200,
  store: store as never,
  interact: settleBoard,
  render: () => <HarmonyBoard />
})

export const compact = defineFixture({
  width: 880,
  store: store as never,
  interact: settleBoard,
  render: () => <HarmonyBoard compact />
})

function FloatingDockBoard(): React.JSX.Element {
  return (
    <div className="relative h-[860px] w-full overflow-hidden bg-background">
      <div className="p-4 text-sm text-muted-foreground">
        Right sidebar footer and the floating workspace launcher share the bottom-right corner
        without overlap.
      </div>
      <div className="fixed right-0 bottom-0 w-[360px] border-t border-border bg-background">
        <StatusBarSurface floatingTerminalOpen={false} placement="bottom" />
      </div>
      <FloatingTerminalToggleButton open={false} onToggle={() => {}} />
    </div>
  )
}

export const floatingDock = defineFixture({
  width: 1272,
  store: store as never,
  setup: () => window.localStorage.removeItem(FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEY),
  render: () => <FloatingDockBoard />
})

export const accountAlignment = accountFixture('zh', 1)
export const accountScrollZh = accountFixture('zh', 7)
export const accountScrollEn = accountFixture('en', 7)

function accountFixture(language: 'zh' | 'en', count: number): ReturnType<typeof defineFixture> {
  return defineFixture({
    width: 1260,
    interact: async () => setRendererUiLanguage(language),
    store: {
      ...wide.store,
      settings: { ...settings, computerAwakeMode: 'auto', uiLanguage: language },
      fetchInactiveClaudeAccountUsage: async () => {},
      rateLimits: createEmptyRateLimitState({
        codex: accountReading,
        claude: { ...accountReading, provider: 'claude' },
        antigravity: {
          ...accountReading,
          provider: 'antigravity',
          session: null,
          weekly: null,
          buckets: [
            'Gemini Models · 5h',
            'Gemini Models · Weekly',
            'Claude and GPT Models · 5h'
          ].map((name, i) => ({
            name,
            usedPercent: [93, 25, 99][i],
            windowMinutes: i === 1 ? 10080 : 300,
            resetsAt: Date.now() + 6060000,
            resetDescription: null
          }))
        }
      })
    },
    setup: () => {
      stubBots(
        [fixtureCos],
        {},
        {
          results: {
            'accounts.antigravityList': {
              selectedAccountId: 'preview',
              activeAccountId: 'preview',
              currentAccount: null,
              accounts: Array.from({ length: count }, (_, i) => ({
                id: i ? `preview-${i}` : 'preview',
                subject: i ? `preview-${i}` : 'preview',
                email: i ? `account-${i + 1}@example.invalid` : 'lin@example.invalid',
                authMethod: 'consumer',
                createdAt: 1,
                updatedAt: 1
              }))
            }
          }
        }
      )
      if (window.api && !window.api.preflight) {
        Reflect.set(window.api, 'preflight', {})
      }
    },
    render: () => (
      <div className="grid h-[690px] grid-cols-[256px_1fr_350px] bg-background">
        <div className="flex flex-col justify-end bg-worktree-sidebar">
          <div className="relative">
            <SidebarToolbar />
          </div>
        </div>
        <div className="native-chat-appearance flex min-w-0 flex-col justify-end bg-chat-pane px-3">
          <NativeChatComposer
            terminalTabId="harmony-preview-tab"
            paneKey="preview"
            targetPtyId="preview"
            agent="codex"
          />
        </div>
        <div className="right-sidebar-column flex min-w-0 flex-col justify-end border-l border-border bg-sidebar">
          <BotItemCommentBox
            bot={fixtureCos}
            item={makeTestBotItem(7)}
            attachTo={{ worktreeId: worktree.id, runtimeEnvironmentId: null }}
            onSend={() => null}
          />
          <StatusBarSurface floatingTerminalOpen={false} placement="bottom" />
        </div>
      </div>
    )
  })
}
