import type React from 'react'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { BotsSettingsPane } from '../bots/BotsSettingsPane'
import type { SettingsRenderContext } from './settings-render-context'
import { hasMergedChild, SettingsMergedChild, SettingsMergedPane } from './settings-merged-pane'
import {
  renderAccountsSettingsSection,
  renderAgentsSettingsSection,
  renderMcpServersSettingsSection,
  renderOrchestrationSettingsSection,
  renderComputerUseSettingsSection,
  renderVoiceSettingsSection
} from './settings-capability-section-renderers'
import {
  renderAppearanceSettingsSection,
  renderChatSettingsSection,
  renderInputSettingsSection,
  renderNotificationsSettingsSection,
  renderShortcutsSettingsSection
} from './settings-interface-secondary-section-renderers'
import { renderFloatingWorkspaceSettingsSection } from './settings-interface-primary-section-renderers'
import {
  renderAutomationsSettingsSection,
  renderGeneralSettingsSection,
  renderSessionHistorySettingsSection
} from './settings-setup-workflow-section-renderers'
import {
  renderAdvancedIaSettingsSection,
  renderTavroAccountIaSettingsSection
} from './settings-ia-privacy-account-section-renderers'
import { renderPluginsSettingsSection } from './settings-advanced-section-renderers'
import {
  renderGitIaSettingsSection,
  renderNetworkProxyIaSettingsSection,
  renderTerminalIaSettingsSection,
  renderSshIaSettingsSection,
  renderIntegrationsIaSettingsSection
} from './settings-ia-connection-section-renderers'

export function renderSettingsIaSections(
  context: SettingsRenderContext,
  t: Translate = translate
): React.JSX.Element {
  return (
    <>
      {renderGeneralIaSettingsSection(context, t)}
      {renderAppearanceIaSettingsSection(context, t)}
      {renderChatIaSettingsSection(context, t)}
      {renderShortcutsIaSettingsSection(context, t)}
      {renderAgentsIaSettingsSection(context, t)}
      {renderAccountsIaSettingsSection(context, t)}
      {renderMcpServersIaSettingsSection(context, t)}
      {renderBotsIaSettingsSection(context, t)}
      {renderNetworkProxyIaSettingsSection(context, t)}
      {renderGitIaSettingsSection(context, t)}
      {renderTerminalIaSettingsSection(context, t)}
      {renderSshIaSettingsSection(context, t)}
      {renderIntegrationsIaSettingsSection(context, t)}
      {renderTavroAccountIaSettingsSection(context, t)}
      {renderAdvancedIaSettingsSection(context, t)}
    </>
  )
}

function renderGeneralIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  return renderGeneralSettingsSection(context, t)
}

function renderAppearanceIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  return (
    <SettingsMergedPane context={context} id="appearance">
      {(childIds) => (
        <>
          {hasMergedChild(childIds, 'appearance')
            ? renderAppearanceSettingsSection(context, t)
            : null}
          {hasMergedChild(childIds, 'notifications') ? (
            <SettingsMergedChild id="notifications">
              {renderNotificationsSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
          {hasMergedChild(childIds, 'floating-workspace') ? (
            <SettingsMergedChild id="floating-workspace">
              {renderFloatingWorkspaceSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
        </>
      )}
    </SettingsMergedPane>
  )
}

function renderChatIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  const { model } = context
  return (
    <SettingsMergedPane
      context={context}
      id="chat"
      forceVisible={model.hasUnsavedChatPromptChanges}
    >
      {(childIds) => (
        <>
          {hasMergedChild(childIds, 'chat') ? renderChatSettingsSection(context) : null}
          {hasMergedChild(childIds, 'input') ? (
            <SettingsMergedChild id="input">
              {renderInputSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
        </>
      )}
    </SettingsMergedPane>
  )
}

function renderShortcutsIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  return renderShortcutsSettingsSection(context, t)
}

function renderAgentsIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  return (
    <SettingsMergedPane context={context} id="agents">
      {(childIds) => (
        <>
          {hasMergedChild(childIds, 'agents') ? renderAgentsSettingsSection(context, t) : null}
          {hasMergedChild(childIds, 'orchestration') ? (
            <SettingsMergedChild id="orchestration">
              {renderOrchestrationSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
          {hasMergedChild(childIds, 'computer-use') ? (
            <SettingsMergedChild id="computer-use">
              {renderComputerUseSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
          {hasMergedChild(childIds, 'voice') ? (
            <SettingsMergedChild id="voice">
              {renderVoiceSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
          {hasMergedChild(childIds, 'session-history') ? (
            <SettingsMergedChild id="session-history">
              {renderSessionHistorySettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
        </>
      )}
    </SettingsMergedPane>
  )
}

function renderAccountsIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  return renderAccountsSettingsSection(context, t)
}

function renderMcpServersIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  const { model } = context
  const isServerSubPage = model.mcpServerSubPage !== null
  return (
    <SettingsMergedPane context={context} id="mcp-servers" hideHeader={isServerSubPage}>
      {(childIds) => (
        <>
          {hasMergedChild(childIds, 'mcp-servers')
            ? renderMcpServersSettingsSection(context, t)
            : null}
          {!isServerSubPage && hasMergedChild(childIds, 'plugins') ? (
            <SettingsMergedChild id="plugins">
              {renderPluginsSettingsSection(context)}
            </SettingsMergedChild>
          ) : null}
        </>
      )}
    </SettingsMergedPane>
  )
}

function renderBotsIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  const { model } = context
  return (
    <SettingsMergedPane context={context} id="bots">
      {(childIds) => (
        <>
          {hasMergedChild(childIds, 'bots') ? (
            <BotsSettingsPane settings={model.settings} updateSettings={model.updateSettings} />
          ) : null}
          {hasMergedChild(childIds, 'automations') ? (
            <SettingsMergedChild id="automations">
              {renderAutomationsSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
        </>
      )}
    </SettingsMergedPane>
  )
}
