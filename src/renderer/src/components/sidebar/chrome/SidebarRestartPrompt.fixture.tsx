import { defineFixture } from '../../../component-fixtures/component-fixture'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import SidebarToolbar from './SidebarToolbar'

function reading(provider: ProviderRateLimits['provider'], weekly: number): ProviderRateLimits {
  return {
    provider,
    status: 'ok',
    session: { usedPercent: 20, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: { usedPercent: weekly, windowMinutes: 10_080, resetsAt: null, resetDescription: null },
    updatedAt: 1,
    error: null,
    usageMetadata: { source: 'oauth', authProvenance: 'system' }
  }
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function footer(args: {
  providers?: readonly ('claude' | 'codex' | 'cursor' | 'grok')[]
  store?: Record<string, unknown>
  appUpdated?: boolean
  later?: boolean
  menu?: boolean
  running?: number
}) {
  const providers = args.providers ?? ['claude']
  return defineFixture({
    width: 256,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: fixture data; the store merges partial state and the shot fails on a bad shape.
    store: {
      settings: { ...getDefaultSettings('/home/fixture'), uiLanguage: 'zh' },
      statusBarItems: providers,
      detectedAgentIds: providers,
      rateLimits: createEmptyRateLimitState({
        ...Object.fromEntries(
          providers.map((name, index) => [name, reading(name, 25 + index * 25)])
        ),
        cursorAuthConfigured: true
      }),
      tavroProfileAuthStatus: {
        activeProfileId: 'local-default',
        configured: true,
        state: 'connected',
        persistence: 'none',
        cloud: {
          cloudProfileId: 'cloud-1',
          userId: 'user-1',
          email: 'seraph@example.com',
          displayName: 'Seraph',
          linkedAt: 1
        }
      },
      agentStatusByPaneKey: acceptedAgentStatuses(
        Array.from({ length: args.running ?? 0 }, (_, index) => {
          const paneKey = `tab-${index}:pane-${index}`
          const now = Date.now()
          return [
            paneKey,
            {
              paneKey,
              state: 'working',
              agentType: 'claude',
              prompt: '',
              updatedAt: now,
              stateStartedAt: now,
              stateHistory: []
            }
          ] as const
        })
      ),
      ...args.store
    } as never,
    setup: () => {
      Reflect.set(window.api, 'preflight', {})
      Reflect.set(window.api, 'app', {
        ...window.api.app,
        onAppBundleUpdated: () => () => {},
        getAppBundleUpdatedState: async () => args.appUpdated === true
      })
    },
    interact: async (frame) => {
      await wait(250)
      if (args.later) {
        document
          .querySelector<HTMLButtonElement>('[data-sidebar-restart-confirm] button:last-of-type')
          ?.click()
        await wait(250)
      }
      if (args.menu) {
        frame.querySelector<HTMLButtonElement>('[data-sidebar-tavro-account-button]')?.click()
        await wait(300)
      }
    },
    render: () => (
      <div
        className="flex flex-col bg-worktree-sidebar"
        style={{ height: args.menu ? 460 : args.appUpdated && !args.later ? 200 : 90 }}
      >
        <SidebarToolbar />
      </div>
    )
  })
}

export const idle = footer({})
export const manyAccounts = footer({ providers: ['claude', 'codex', 'cursor', 'grok'] })
export const popupWhileRunning = footer({ appUpdated: true, running: 2 })
export const popupWhenIdle = footer({ appUpdated: true })
export const afterLater = footer({ appUpdated: true, later: true })
export const menuAfterLater = footer({ appUpdated: true, later: true, menu: true })
