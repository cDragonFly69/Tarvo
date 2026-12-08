import { defineFixture } from '@/component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type { AgentCliInventoryEntry } from '../../../../../shared/agent-launch/installation/agent-cli-update'
import { AgentCliUpdateCenterBody } from './AgentCliUpdateCenterBody'
import type { AgentCliUpdateGroup } from './AgentCliUpdateList'

const SAMPLE_INSTALLED: readonly AgentCliInventoryEntry[] = [
  {
    agent: 'claude',
    installedVersion: '2.1.339',
    latestVersion: '2.1.339',
    updateAvailable: false,
    installSource: 'native',
    program: '/Users/dragonfly/.local/bin/claude'
  },
  {
    agent: 'codex',
    installedVersion: '0.126.0',
    latestVersion: '0.128.2',
    updateAvailable: true,
    installSource: 'npm',
    program: '/opt/homebrew/bin/codex',
    command: 'codex update',
    runnable: true
  },
  {
    agent: 'antigravity',
    installedVersion: '1.5.25',
    latestVersion: '1.5.25',
    updateAvailable: false,
    installSource: 'native',
    program: '/Users/dragonfly/.local/bin/agy'
  }
]

const SAMPLE_GROUPS: readonly AgentCliUpdateGroup[] = [
  {
    hostKey: '',
    label: null,
    rows: [
      {
        hostKey: '',
        agent: 'codex',
        update: {
          agent: 'codex',
          installedVersion: '0.126.0',
          latestVersion: '0.128.2',
          command: 'codex update',
          runnable: true
        },
        run: null
      }
    ]
  }
]

export const withUpdates = defineFixture({
  width: 400,
  setup: () => setRendererUiLanguage('zh'),
  render: () => (
    <div className="bg-background p-4">
      <div className="w-[360px] overflow-hidden rounded-xl border border-border bg-popover shadow-xl">
        <AgentCliUpdateCenterBody
          appVersion="1.4.216-local.1796662672863.50dc3fbd6856"
          updateStatus={{ state: 'idle' }}
          groups={SAMPLE_GROUPS}
          installed={SAMPLE_INSTALLED}
          checking={false}
          lastCheckedAt={new Date('2026-12-08T09:05:19+08:00').getTime()}
          onCheckNow={() => {}}
          onUpdateRow={() => {}}
          onUpdateAll={() => {}}
          onDownloadAppUpdate={() => {}}
          onInstallAppUpdate={() => {}}
          onOpenSettings={() => {}}
        />
      </div>
    </div>
  )
})

export const downloadingProgress = defineFixture({
  width: 400,
  setup: () => setRendererUiLanguage('zh'),
  render: () => (
    <div className="bg-background p-4">
      <div className="w-[360px] overflow-hidden rounded-xl border border-border bg-popover shadow-xl">
        <AgentCliUpdateCenterBody
          appVersion="1.4.217-local.1796662672863.50dc3fbd6856"
          updateStatus={{ state: 'downloading', version: '1.4.218', percent: 64 }}
          groups={[
            {
              hostKey: '',
              label: null,
              rows: [
                {
                  hostKey: '',
                  agent: 'antigravity',
                  update: {
                    agent: 'antigravity',
                    installedVersion: '1.5.25',
                    latestVersion: '1.5.26',
                    command: 'agy update',
                    runnable: true
                  },
                  run: { phase: 'running', percent: 48, stage: 'downloading' }
                }
              ]
            }
          ]}
          installed={SAMPLE_INSTALLED}
          checking={false}
          lastCheckedAt={new Date('2026-12-09T00:06:43+08:00').getTime()}
          onCheckNow={() => {}}
          onUpdateRow={() => {}}
          onUpdateAll={() => {}}
          onDownloadAppUpdate={() => {}}
          onInstallAppUpdate={() => {}}
          onOpenSettings={() => {}}
        />
      </div>
    </div>
  )
})

export const allCurrent = defineFixture({
  width: 400,
  setup: () => setRendererUiLanguage('zh'),
  render: () => (
    <div className="bg-background p-4">
      <div className="w-[360px] overflow-hidden rounded-xl border border-border bg-popover shadow-xl">
        <AgentCliUpdateCenterBody
          appVersion="1.4.216"
          updateStatus={{ state: 'idle' }}
          groups={[]}
          installed={SAMPLE_INSTALLED.map((entry) => ({
            ...entry,
            latestVersion: entry.installedVersion,
            updateAvailable: false
          }))}
          checking={false}
          lastCheckedAt={new Date('2026-12-08T09:05:19+08:00').getTime()}
          onCheckNow={() => {}}
          onUpdateRow={() => {}}
          onUpdateAll={() => {}}
          onDownloadAppUpdate={() => {}}
          onInstallAppUpdate={() => {}}
          onOpenSettings={() => {}}
        />
      </div>
    </div>
  )
})
