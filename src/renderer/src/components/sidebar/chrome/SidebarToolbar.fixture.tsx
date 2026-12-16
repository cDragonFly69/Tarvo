import React from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { TooltipProvider } from '@/components/ui/tooltip'
import { worktreeWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { TavroProfileAuthStatus } from '../../../../../shared/tavro-profiles/tavro-profiles'
import SidebarToolbar from './SidebarToolbar'

function SidebarFooter({ width }: { width: number }): React.JSX.Element {
  return (
    <TooltipProvider>
      <div className="flex h-[180px] items-end" style={{ paddingLeft: 24 }}>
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

const signedInAuth: TavroProfileAuthStatus = {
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
}

const signedOutAuth: TavroProfileAuthStatus = {
  activeProfileId: 'local-default',
  configured: true,
  state: 'local',
  persistence: 'none'
}

function reading(sessionUsed: number, weeklyUsed: number): ProviderRateLimits {
  return {
    provider: 'codex',
    status: 'ok',
    session: {
      usedPercent: sessionUsed,
      windowMinutes: 300,
      resetsAt: null,
      resetDescription: null
    },
    weekly: {
      usedPercent: weeklyUsed,
      windowMinutes: 10_080,
      resetsAt: null,
      resetDescription: null
    },
    updatedAt: 1,
    error: null
  }
}

function toolbarStore(
  rateLimits: ProviderRateLimits,
  auth: TavroProfileAuthStatus,
  uiLanguage: 'en' | undefined = undefined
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
  uiLanguage: 'en' | undefined = undefined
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
    render: () => <SidebarFooter width={256} />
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
