import React from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { TooltipProvider } from '@/components/ui/tooltip'
import { worktreeWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { TavroProfileAuthStatus } from '../../../../../shared/tavro-profiles/tavro-profiles'
import SidebarToolbar from './SidebarToolbar'

function SidebarFooter({
  width,
  height = 180
}: {
  width: number
  height?: number
}): React.JSX.Element {
  return (
    <TooltipProvider>
      <div className="flex items-end" style={{ paddingLeft: 24, height }}>
        <div
          data-sidebar-content-shell=""
          className="relative flex h-full flex-col overflow-hidden bg-worktree-sidebar"
          style={{ width }}
        >
          <div className="relative mt-auto shrink-0">
            <SidebarToolbar />
          </div>
        </div>
        <div className="h-full flex-1 bg-background" />
      </div>
    </TooltipProvider>
  )
}

const repo = {
  id: 'fixture-repo',
  path: '/home/fixture/Tavro',
  displayName: 'Tavro',
  badgeColor: '',
  addedAt: 1,
  kind: 'git' as const,
  executionHostId: 'local' as const
}

const worktree = {
  id: `${repo.id}::${repo.path}`,
  repoId: repo.id,
  hostId: 'local' as const,
  instanceId: 'fixture-instance',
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

const baseSettings = getDefaultSettings('/home/fixture')

const signedInAuth = {
  activeProfileId: 'local-default',
  configured: true,
  state: 'connected',
  persistence: 'none',
  cloud: {
    cloudProfileId: 'cloud-1',
    userId: 'user-1',
    email: 'alex@example.com',
    displayName: 'Alex Chen',
    linkedAt: 1
  }
} satisfies TavroProfileAuthStatus

const signedOutAuth: TavroProfileAuthStatus = {
  activeProfileId: 'local-default',
  configured: true,
  state: 'local',
  persistence: 'none'
}

function reading(sessionUsed: number, weeklyUsed: number): ProviderRateLimits {
  return {
    provider: 'codex',
    planType: 'plus',
    status: 'ok',
    session: {
      usedPercent: sessionUsed,
      windowMinutes: 300,
      resetsAt: Date.now() + 134 * 60000,
      resetDescription: null
    },
    weekly: {
      usedPercent: weeklyUsed,
      windowMinutes: 10_080,
      resetsAt: Date.now() + 4832 * 60000,
      resetDescription: null
    },
    updatedAt: 1,
    error: null
  }
}

const UPDATE_CENTER_HOST = {
  updates: [
    {
      agent: 'codex' as const,
      installedVersion: '0.126.0',
      latestVersion: '0.128.2',
      command: 'codex update',
      runnable: true
    }
  ],
  installed: [
    {
      agent: 'claude' as const,
      installedVersion: '2.1.339',
      latestVersion: '2.1.339',
      updateAvailable: false,
      installSource: 'native' as const,
      program: '/Users/dragonfly/.local/bin/claude'
    },
    {
      agent: 'codex' as const,
      installedVersion: '0.126.0',
      latestVersion: '0.128.2',
      updateAvailable: true,
      installSource: 'npm' as const,
      program: '/opt/homebrew/bin/codex',
      command: 'codex update',
      runnable: true
    },
    {
      agent: 'antigravity' as const,
      installedVersion: '1.5.25',
      latestVersion: '1.5.25',
      updateAvailable: false,
      installSource: 'native' as const,
      program: '/Users/dragonfly/.local/bin/agy'
    }
  ],
  runs: {}
}

function stubUpdateCenterApi(): void {
  const api = window.api as { preflight?: unknown; updater?: Record<string, unknown> } | undefined
  if (!api) {
    return
  }
  if (!api.preflight) {
    api.preflight = {}
  }
  api.updater = {
    ...api.updater,
    getVersion: async () => '1.5.0',
    check: async () => undefined
  }
}

function updateCenterStore(rateLimits: ProviderRateLimits, auth: TavroProfileAuthStatus) {
  return {
    ...toolbarStore(rateLimits, auth, 'zh'),
    updateStatus: { state: 'available', version: '2.1.0', changelog: null },
    agentCliUpdates: new Map([['', UPDATE_CENTER_HOST]]),
    forceCheckAgentCliUpdates: async () => {},
    checkAgentCliUpdatesOnOpen: async () => {}
  }
}

async function waitForMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

async function openUpdateCenterFromAccountMenu(frame: HTMLElement): Promise<void> {
  await waitForMs(250)
  frame.querySelector<HTMLButtonElement>('[data-sidebar-settings-button]')?.click()
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
  document.querySelector<HTMLButtonElement>('[data-account-menu-item="updates"]')?.click()
  await waitForMs(450)
}

async function openUpdateCenterFromIcon(frame: HTMLElement): Promise<void> {
  await waitForMs(250)
  frame.querySelector<HTMLButtonElement>('[data-sidebar-update-icon]')?.click()
  await waitForMs(450)
}

function toolbarStore(
  rateLimits: ProviderRateLimits,
  auth: TavroProfileAuthStatus,
  uiLanguage: 'en' | 'zh' | undefined = undefined
) {
  return {
    settings: {
      ...baseSettings,
      ...(uiLanguage ? { uiLanguage } : {}),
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
      activeCodexManagedAccountId: 'codex-linzhou'
    },
    statusBarVisible: true,
    statusBarItems: ['codex'] as const,
    detectedAgentIds: ['codex'] as const,
    ensureDetectedAgents: async () => ['codex'] as const,
    fetchInactiveCodexAccountUsage: async () => {},
    rateLimits: createEmptyRateLimitState({ codex: rateLimits }),
    tavroProfileAuthStatus: auth,
    repos: [repo],
    worktreesByRepo: { [repo.id]: [worktree] },
    activeView: 'terminal',
    activeWorktreeId: worktree.id,
    activeWorkspaceKey: worktreeWorkspaceKey(worktree.id),
    activeWorkspaceExecutionHostId: 'local'
  }
}

function openAccountMenu(frame: HTMLElement): void {
  frame.querySelector<HTMLButtonElement>('[data-sidebar-settings-button]')?.click()
}

function footerFixture(
  rateLimits: ProviderRateLimits,
  auth: TavroProfileAuthStatus,
  openMenu = false,
  uiLanguage: 'en' | 'zh' | undefined = undefined
) {
  return defineFixture({
    width: 420,
    store: toolbarStore(rateLimits, auth, uiLanguage) as never,
    setup: () => {
      if (window.api && !window.api.preflight) {
        ;(window.api as { preflight?: unknown }).preflight = {}
      }
    },
    interact: openMenu ? openAccountMenu : undefined,
    render: () => <SidebarFooter width={304} />
  })
}

export const workspaceIcons = defineFixture({
  width: 280,
  store: {
    activeView: 'terminal',
    activeWorktreeId: 'fixture-workspace',
    activeWorkspaceKey: worktreeWorkspaceKey('fixture-workspace'),
    activeWorkspaceExecutionHostId: 'local'
  },
  render: () => (
    <div className="bg-worktree-sidebar">
      <SidebarToolbar />
    </div>
  )
})

export const footerDefault = defineFixture({
  width: 520,
  render: () => <SidebarFooter width={256} />
})

export const footerNormalSignedIn = footerFixture(reading(24, 57), signedInAuth)
export const accountCardWithAccount = footerFixture(reading(24, 57), signedInAuth, false, 'zh')

const zeroAccountSettings = {
  ...toolbarStore(reading(24, 57), signedInAuth, 'zh').settings,
  codexManagedAccounts: [],
  activeCodexManagedAccountId: null
}

export const accountCardZeroAccounts = defineFixture({
  width: 420,
  store: {
    ...toolbarStore(reading(24, 57), signedInAuth, 'zh'),
    settings: zeroAccountSettings,
    rateLimits: createEmptyRateLimitState({
      codex: {
        provider: 'codex',
        status: 'unavailable',
        session: null,
        weekly: null,
        updatedAt: 1,
        error: 'Codex not signed in'
      }
    })
  } as never,
  setup: () => {
    if (window.api && !window.api.preflight) {
      Reflect.set(window.api, 'preflight', {})
    }
  },
  render: () => <SidebarFooter width={256} />
})

export const quotaRings = defineFixture({
  width: 420,
  store: {
    ...toolbarStore(
      reading(82, 40),
      { ...signedInAuth, cloud: { ...signedInAuth.cloud, displayName: 'Seraph' } },
      'zh'
    ),
    statusBarItems: ['codex', 'claude', 'cursor'],
    detectedAgentIds: ['codex', 'claude', 'cursor'],
    rateLimits: createEmptyRateLimitState({
      codex: reading(82, 40),
      claude: {
        ...reading(15, 25),
        provider: 'claude',
        usageMetadata: { source: 'oauth', authProvenance: 'system' }
      },
      cursor: { ...reading(40, 60), provider: 'cursor' },
      cursorAuthConfigured: true
    }),
    fetchInactiveClaudeAccountUsage: async () => {}
  } as never,
  setup: stubUpdateCenterApi,
  render: () => <SidebarFooter width={256} />
})

function quotaPanel(event: 'mouseover' | 'click') {
  return defineFixture({
    ...quotaRings,
    render: () => <SidebarFooter width={256} height={540} />,
    interact: async (frame) => {
      const ring = frame.querySelector<HTMLButtonElement>(
        '[data-sidebar-account-switcher="claude"]'
      )
      if (!ring) {
        throw new Error('Missing Claude ring')
      }
      ring.dispatchEvent(new MouseEvent(event, { bubbles: true }))
      await waitForMs(450)
    }
  })
}

export const quotaRingsSummary = quotaPanel('mouseover')
export const quotaRingsSwitcher = quotaPanel('click')

export const accountCardFilteredPopover = defineFixture({
  width: 420,
  store: {
    ...toolbarStore(reading(24, 57), signedInAuth, 'zh'),
    statusBarItems: ['codex', 'claude'] as const,
    detectedAgentIds: ['codex', 'claude'] as const,
    rateLimits: createEmptyRateLimitState({
      codex: reading(24, 57),
      claude: {
        ...reading(24, 57),
        provider: 'claude',
        status: 'unavailable',
        session: null,
        weekly: null,
        error: 'No subscription plan — API key billing',
        usageMetadata: { failureKind: 'missing-credentials', attemptedSources: [] }
      }
    }),
    fetchInactiveCodexAccountUsage: async () => {},
    fetchInactiveClaudeAccountUsage: async () => {}
  } as never,
  setup: () => {
    if (window.api && !window.api.preflight) {
      Reflect.set(window.api, 'preflight', {})
    }
  },
  interact: async (frame) => {
    await waitForMs(250)
    frame.querySelector<HTMLButtonElement>('[data-sidebar-account-switcher]')?.click()
    await waitForMs(200)
  },
  render: () => <SidebarFooter width={256} height={360} />
})
export const footerNormalSignedInMenu = footerFixture(reading(24, 57), signedInAuth, true)
export const footerLowSignedOut = footerFixture(reading(97, 95), signedOutAuth)
export const footerLowSignedOutMenu = footerFixture(reading(97, 95), signedOutAuth, true)
export const footerExhaustedSignedIn = footerFixture(reading(100, 100), signedInAuth)
export const footerExhaustedSignedOut = footerFixture(reading(100, 100), signedOutAuth)

export const footerUpdateSignedIn = defineFixture({
  width: 420,
  store: {
    ...toolbarStore(reading(24, 57), signedInAuth),
    updateStatus: { state: 'available', version: '2.1.0', changelog: null }
  } as never,
  setup: () => {
    if (window.api && !window.api.preflight) {
      ;(window.api as { preflight?: unknown }).preflight = {}
    }
  },
  render: () => <SidebarFooter width={256} />
})

export const footerEnglishSignedInMenu = footerFixture(reading(24, 57), signedInAuth, true, 'en')
export const footerEnglishLowSignedOut = footerFixture(reading(97, 95), signedOutAuth, false, 'en')

export const footerUpdateCenterPopover = defineFixture({
  width: 520,
  store: updateCenterStore(reading(24, 57), signedInAuth) as never,
  setup: stubUpdateCenterApi,
  interact: openUpdateCenterFromAccountMenu,
  render: () => <SidebarFooter width={256} height={640} />
})

export const footerUpdateCenterIconPopover = defineFixture({
  width: 520,
  store: updateCenterStore(reading(24, 57), signedInAuth) as never,
  setup: stubUpdateCenterApi,
  interact: openUpdateCenterFromIcon,
  render: () => <SidebarFooter width={256} height={640} />
})
