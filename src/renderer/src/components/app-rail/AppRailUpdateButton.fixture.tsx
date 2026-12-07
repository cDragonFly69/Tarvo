import { defineFixture } from '@/component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { useHelpMenuController } from '../sidebar/chrome/help-menu-controller'
import { ProviderQuotaRingRailView } from '../status-bar/usage/ProviderQuotaRingRail'
import { AppRailUpdateButton } from './AppRailUpdateButton'
import { AppRailAccountMenu } from './AppRailAccountMenu'
import type { UpdateStatus } from '../../../../shared/updater/update-status-types'

const offer: UpdateStatus = { state: 'available', version: '1.4.216', changelog: null }
function UpdateRail(): React.JSX.Element {
  const help = useHelpMenuController()
  return (
    <div className="flex h-96 bg-background">
      <div className="flex w-14 flex-col items-center justify-end gap-1.5 border-r border-border bg-worktree-sidebar py-2">
        <AppRailUpdateButton />
        <ProviderQuotaRingRailView
          orientation="vertical"
          providers={[
            {
              provider: 'codex',
              status: 'ok',
              updatedAt: 1,
              error: null,
              weekly: null,
              session: {
                usedPercent: 20,
                windowMinutes: 300,
                resetsAt: null,
                resetDescription: null
              }
            }
          ]}
          onRefresh={() => {}}
          onManageProvider={() => {}}
        />
        <AppRailAccountMenu help={help} settingsActive={false} onOpenSettings={() => {}} tabStop />
      </div>
    </div>
  )
}
function fixture(status: UpdateStatus) {
  return defineFixture({
    width: 360,
    store: { updateStatus: status },
    setup: () => {
      setRendererUiLanguage('zh')
      delete document.documentElement.dataset.updateDownloadRequest
      window.api.updater.getVersion = async () => '1.4.215-local.1796623687150.91eac242'
      window.api.updater.check = async () => useAppStore.getState().setUpdateStatus(offer)
      window.api.updater.download = async (options) => {
        document.documentElement.dataset.updateDownloadRequest = JSON.stringify(options)
        useAppStore
          .getState()
          .setUpdateStatus({ state: 'downloading', version: '1.4.216', percent: 42 })
      }
      window.api.updater.quitAndInstall = async () => {
        useAppStore
          .getState()
          .setUpdateStatus({ state: 'downloaded', version: '1.4.216', installing: true })
      }
    },
    render: () => <UpdateRail />
  })
}
export const available = fixture(offer)
export const downloading = fixture({ state: 'downloading', version: '1.4.216', percent: 42 })
export const failed = fixture({
  state: 'error',
  version: '1.4.216',
  message: 'Download interrupted',
  failurePhase: 'download',
  retryable: true
})
export const installing = fixture({ state: 'downloaded', version: '1.4.216', installing: true })
export const idle = fixture({ state: 'idle' })
