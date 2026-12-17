import type React from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { ManagedNetworkSettingsSection } from '../advanced/network/ManagedNetworkSettingsSection'
import { NodeDistMirrorSettingField } from '../advanced/network/NodeDistMirrorSettingField'
import { AgentNetworkProxySection } from '../agents/network/AgentNetworkProxySection'
import { ProxyCliInstallSection } from '../agents/network/ProxyCliInstallSection'
import { SshHostsHeaderSlot, SshHostsHeaderSlotProvider } from '../ssh/ssh-hosts-header-slot'
import { SshPane } from '../ssh/SshPane'
import type { SettingsRenderContext } from './settings-render-context'
import { hasMergedChild, SettingsMergedChild, SettingsMergedPane } from './settings-merged-pane'
import {
  renderWorkspaceCleanupSettingsSection,
  renderIntegrationsSettingsSection
} from './settings-setup-workflow-section-renderers'
import {
  renderGitSettingsSection,
  renderTasksSettingsSection
} from './settings-git-task-section-renderers'
import {
  renderQuickCommandsSettingsSection,
  renderTerminalSettingsSection
} from './settings-interface-primary-section-renderers'
import { renderServersSettingsSection } from './settings-remote-security-section-renderers'
import { renderLinearSettingsSection } from './settings-capability-section-renderers'

export function NetworkProxySettingsPanel({
  settings,
  updateSettings,
  t: providedTranslate
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
  t?: Translate
}): React.JSX.Element {
  const hookTranslate = useTranslate()
  const t = providedTranslate ?? hookTranslate
  return (
    <>
      <SettingsGroup
        title={t('settings.ia.networkProxy.groupTitle', 'Network proxy')}
        description={t(
          'settings.ia.networkProxy.groupDescription',
          'Proxy settings for Tavro network requests, managed routing, and local terminal children.'
        )}
      >
        <AgentNetworkProxySection settings={settings} embedded showCliInstall={false} />
      </SettingsGroup>
      <SettingsGroup
        title={t('settings.ia.networkProxy.cliGroupTitle', 'CLI tools')}
        description={t(
          'settings.ia.networkProxy.cliGroupDescription',
          'Download and install agent CLIs in-app through the configured proxy.'
        )}
      >
        <ProxyCliInstallSection settings={settings} />
      </SettingsGroup>
      <SettingsGroup
        title={t('settings.managedNetwork.title', 'Managed network')}
        description={t(
          'settings.managedNetwork.description',
          'Strict proxy protection, Claude proxy and connections'
        )}
      >
        <ManagedNetworkSettingsSection />
        <SearchableSetting
          title={t(
            'auto.components.settings.AdvancedNetworkSettingsSection.nodeDistMirrorLabel',
            'Node.js Download Mirror'
          )}
          description={t(
            'auto.components.settings.AdvancedNetworkSettingsSection.nodeDistMirrorDescription',
            'Optional. A copy of nodejs.org/dist that Tavro uses first when it installs Node on SSH and WSL servers. Each file is still checked against the release Tavro expects.'
          )}
          keywords={['node', 'nodejs', 'mirror', 'download', 'proxy', 'network']}
          className="space-y-3 py-3"
        >
          <NodeDistMirrorSettingField
            value={settings.nodeDistMirrorUrl}
            onCommit={(nodeDistMirrorUrl) => updateSettings({ nodeDistMirrorUrl })}
          />
        </SearchableSetting>
      </SettingsGroup>
    </>
  )
}

export function renderNetworkProxyIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  const { model } = context
  return (
    <SettingsMergedPane context={context} id="network-proxy">
      <NetworkProxySettingsPanel
        settings={model.settings}
        updateSettings={model.updateSettings}
        t={t}
      />
    </SettingsMergedPane>
  )
}

export function renderGitIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  const { model } = context
  return (
    <SettingsMergedPane
      context={context}
      id="git"
      forceVisible={model.hasUnsavedCommitPromptChanges || model.hasUnsavedBranchPromptChanges}
    >
      {(childIds) => (
        <>
          {hasMergedChild(childIds, 'git') ? renderGitSettingsSection(context, t) : null}
          {hasMergedChild(childIds, 'workspace-cleanup') ? (
            <SettingsMergedChild id="workspace-cleanup">
              {renderWorkspaceCleanupSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
        </>
      )}
    </SettingsMergedPane>
  )
}

export function renderTerminalIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  return (
    <SettingsMergedPane context={context} id="terminal">
      {(childIds) => (
        <>
          {hasMergedChild(childIds, 'terminal') ? renderTerminalSettingsSection(context, t) : null}
          {hasMergedChild(childIds, 'quick-commands') ? (
            <SettingsMergedChild id="quick-commands">
              {renderQuickCommandsSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
        </>
      )}
    </SettingsMergedPane>
  )
}

export function renderSshIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  const { model, view } = context
  const sshMounted = view.isSectionMounted('ssh')
  return (
    <SshHostsHeaderSlotProvider>
      <SettingsMergedPane
        context={context}
        id="ssh"
        headerAction={sshMounted ? <SshHostsHeaderSlot /> : undefined}
      >
        {(childIds) => (
          <>
            {hasMergedChild(childIds, 'ssh') && sshMounted ? (
              <SshPane addTargetIntentSignal={model.sshHostAddIntentSignal} />
            ) : null}
            {hasMergedChild(childIds, 'servers') ? (
              <SettingsMergedChild id="servers">
                {renderServersSettingsSection(context, t)}
              </SettingsMergedChild>
            ) : null}
          </>
        )}
      </SettingsMergedPane>
    </SshHostsHeaderSlotProvider>
  )
}

export function renderIntegrationsIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  return (
    <SettingsMergedPane context={context} id="integrations">
      {(childIds) => (
        <>
          {hasMergedChild(childIds, 'integrations')
            ? renderIntegrationsSettingsSection(context, t)
            : null}
          {hasMergedChild(childIds, 'tasks') ? (
            <SettingsMergedChild id="tasks">
              {renderTasksSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
          {hasMergedChild(childIds, 'linear') ? (
            <SettingsMergedChild id="linear">
              {renderLinearSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
        </>
      )}
    </SettingsMergedPane>
  )
}
