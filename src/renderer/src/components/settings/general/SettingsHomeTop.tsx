import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { TOGGLE_WORKSPACE_BOARD_EVENT } from '@/components/sidebar/workspace-board/surface/useWorkspaceBoardPanel'
import { requestScrollToCurrentWorkspaceReveal } from '@/lib/workspace/navigation/scroll-to-current-workspace-status'
import { TavroAccountSettingsPane } from '../accounts/tavro/TavroAccountSettingsPane'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsNavigationRow } from '../form-controls/SettingsNavigationRow'
import { SettingsUpdateCenterDialog } from './SettingsUpdateCenterDialog'

/** First-screen top of Settings: Tavro account sign-in/status, then consolidated removed footer actions. */
export function SettingsHomeTop(): React.JSX.Element {
  const t = useTranslate()
  const [updateCenterOpen, setUpdateCenterOpen] = useState(false)
  const showAccount = !isWebClientLocation()
  return (
    <>
      {showAccount ? (
        <section data-settings-home-account="">
          <SettingsGroup
            title={t('sidebar.accountMenu.settingsAccountTitle', 'Tavro account sign-in')}
            description={t(
              'settings.home.accountDescription',
              '登录、查看账号状态，或同步与退出 Tavro 账号。'
            )}
            bodyClassName="px-5 py-4"
          >
            <TavroAccountSettingsPane />
          </SettingsGroup>
        </section>
      ) : null}
      <SettingsGroup
        title={t('settings.quickEntries.title', '快捷入口')}
        description={t(
          'settings.quickEntries.description',
          '工作区看板、插件、定位当前工作区、更新中心与诊断工具。'
        )}
        id="settings-quick-entries"
      >
        <SettingsNavigationRow
          title={t('settings.quickEntries.workspaceBoard', '工作区看板')}
          description={t(
            'settings.quickEntries.workspaceBoardDescription',
            '打开或收起侧边栏工作区看板。'
          )}
          onClick={() => {
            const store = useAppStore.getState()
            if (store.activeView === 'settings') {
              store.closeSettingsPage()
            }
            window.dispatchEvent(new CustomEvent(TOGGLE_WORKSPACE_BOARD_EVENT))
          }}
        />
        <SettingsNavigationRow
          title={t('settings.quickEntries.plugins', '插件与扩展中心')}
          description={t(
            'settings.quickEntries.pluginsDescription',
            '安装和管理 Tavro 插件与扩展。'
          )}
          onClick={() =>
            useAppStore.getState().openSettingsTarget({ pane: 'plugins', repoId: null })
          }
        />
        <SettingsNavigationRow
          title={t('settings.quickEntries.revealWorkspace', '定位当前工作区')}
          description={t(
            'settings.quickEntries.revealWorkspaceDescription',
            '在侧边栏中滚动并高亮当前工作区。'
          )}
          onClick={() => {
            const store = useAppStore.getState()
            if (store.activeView === 'settings') {
              store.closeSettingsPage()
            }
            requestScrollToCurrentWorkspaceReveal()
          }}
        />
        <SettingsNavigationRow
          title={t('settings.quickEntries.updateCenter', '下载 / 更新中心')}
          description={t(
            'settings.quickEntries.updateCenterDescription',
            '检查 Tavro 桌面应用和智能体 CLI 更新。'
          )}
          onClick={() => setUpdateCenterOpen(true)}
        />
        <SettingsNavigationRow
          title={t('settings.quickEntries.diagnostics', '隐私与本地诊断工具')}
          description={t(
            'settings.quickEntries.diagnosticsDescription',
            '导出本地诊断文件并查看隐私说明。'
          )}
          onClick={() =>
            useAppStore.getState().openSettingsTarget({ pane: 'privacy', repoId: null })
          }
        />
      </SettingsGroup>
      {updateCenterOpen ? (
        <SettingsUpdateCenterDialog open={updateCenterOpen} onOpenChange={setUpdateCenterOpen} />
      ) : null}
    </>
  )
}
