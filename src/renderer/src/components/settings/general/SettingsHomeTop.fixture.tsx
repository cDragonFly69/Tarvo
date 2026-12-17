import { defineFixture } from '../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import { SettingsHomeTop } from './SettingsHomeTop'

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
      program: '/Users/developer/.local/bin/claude'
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
      program: '/Users/developer/.local/bin/agy'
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

const store = {
  settings: { ...getDefaultSettings('/home/fixture'), uiLanguage: 'zh' as const },
  tavroProfileAuthStatus: {
    activeProfileId: 'local-default',
    configured: true,
    state: 'local' as const,
    persistence: 'none' as const
  },
  fetchTavroProfileAuthStatus: async () => undefined,
  updateStatus: { state: 'available', version: '2.1.0', changelog: null },
  agentCliUpdates: new Map([['', UPDATE_CENTER_HOST]]),
  forceCheckAgentCliUpdates: async () => {},
  checkAgentCliUpdatesOnOpen: async () => {}
}

async function openInlineUpdateCenter(frame: HTMLElement): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 250))
  const entry = Array.from(frame.querySelectorAll<HTMLButtonElement>('[data-settings-row]')).find(
    (row) =>
      row.textContent?.includes('Downloads & updates') || row.textContent?.includes('更新中心')
  )
  entry?.click()
  await new Promise((resolve) => setTimeout(resolve, 450))
}

export const updateCenterInline = defineFixture({
  width: 820,
  store: store as never,
  setup: stubUpdateCenterApi,
  interact: openInlineUpdateCenter,
  render: () => (
    <div className="settings-view-shell bg-background p-6 text-foreground">
      <div className="mx-auto max-w-[720px] space-y-6">
        <SettingsHomeTop />
      </div>
    </div>
  )
})
