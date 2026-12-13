import { SettingsHeader } from '../navigation/SettingsHeader'
import { getGeneralSubPageTitle } from '../general/general-sub-pages'
import { ActiveSettingsSectionProvider } from '../section-layout/SettingsSection'
import { SettingsContentScrollElementProvider } from './settings-content-scroll-element'
import { SettingsSidebar } from '../navigation/SettingsSidebar'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsInteractionController } from './use-settings-interaction-controller'
import type { SettingsRenderContext } from './settings-render-context'
import {
  renderAccountsSettingsSection,
  renderAgentsSettingsSection,
  renderDesktopCapabilitySettingsSections,
  renderLinearSettingsSection,
  renderMcpServersSettingsSection,
  renderOrchestrationSettingsSection
} from './settings-capability-section-renderers'
import {
  renderArtifactsSettingsSection,
  renderSessionHistorySettingsSection,
  renderAutomationsSettingsSection,
  renderGeneralSettingsSection,
  renderIntegrationsSettingsSection,
  renderMobileSettingsSection,
  renderTavroAccountSettingsSection,
  renderSetupGuideSettingsSection,
  renderShareSkillsSettingsSection,
  renderSharedLinksSettingsSection,
  renderWorkspaceCleanupSettingsSection
} from './settings-setup-workflow-section-renderers'
import {
  renderGitSettingsSection,
  renderTasksSettingsSection
} from './settings-git-task-section-renderers'
import {
  renderBrowserSettingsSection,
  renderFloatingWorkspaceSettingsSection,
  renderMobileEmulatorSettingsSection,
  renderQuickCommandsSettingsSection,
  renderTerminalSettingsSection
} from './settings-interface-primary-section-renderers'
import {
  renderAppearanceSettingsSection,
  renderChatSettingsSection,
  renderInputSettingsSection,
  renderNotificationsSettingsSection,
  renderShortcutsSettingsSection,
  renderStatsSettingsSection
} from './settings-interface-secondary-section-renderers'
import {
  renderDeveloperPermissionsSettingsSection,
  renderPrivacySettingsSection,
  renderServersSettingsSection,
  renderSshSettingsSection
} from './settings-remote-security-section-renderers'
import {
  renderAdvancedSettingsSection,
  renderDevSettingsSection,
  renderExperimentalSettingsSection,
  renderPluginsSettingsSection
} from './settings-advanced-section-renderers'
import { renderProjectSettingsSections } from './settings-project-section-renderer'
import { renderBotsSettingsSections } from '../bots/settings-bots-section-renderer'
import { botIdFromSettingsSectionId, isBotsSettingsSection } from '../bots/bot-settings-section-ids'
import {
  SettingsHostScopePicker,
  shouldShowSettingsHostScopePicker
} from '../host-scope/SettingsHostScopePicker'

export function renderSettingsLoading(
  interactions: SettingsInteractionController,
  t: Translate = translate
): React.JSX.Element {
  return (
    <div
      data-settings-modal-backdrop=""
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/32 backdrop-blur-xs [-webkit-app-region:no-drag] sm:p-6 sm:pt-11 lg:p-10"
    >
      <div
        ref={interactions.setSettingsRootNode}
        role="dialog"
        aria-modal="true"
        aria-label={t('settings.breadcrumb.settings', 'Settings')}
        data-app-modal=""
        className="settings-view-shell relative flex size-full min-h-0 min-w-0 overflow-hidden bg-background text-foreground outline-none sm:max-h-[60rem] sm:max-w-[80rem] sm:rounded-2xl sm:border sm:border-border/80 sm:shadow-2xl/40"
      >
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          {t('auto.components.settings.Settings.c7ad095d96', 'Loading settings...')}
        </div>
      </div>
    </div>
  )
}

let settingsBackdropPress = false

export function renderSettingsPage(
  context: SettingsRenderContext,
  t: Translate = translate
): React.JSX.Element {
  const { model, interactions, navigation, actions, view } = context
  return (
    <div
      data-settings-modal-backdrop=""
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/32 backdrop-blur-xs [-webkit-app-region:no-drag] sm:p-6 sm:pt-11 lg:p-10"
      onPointerDown={(event) => {
        settingsBackdropPress = event.target === event.currentTarget
      }}
      onPointerUp={(event) => {
        if (event.target !== event.currentTarget) {
          settingsBackdropPress = false
        }
      }}
      onClick={(event) => {
        if (settingsBackdropPress && event.target === event.currentTarget) {
          void interactions.closeSettingsPageWithPromptGuard()
        }
        settingsBackdropPress = false
      }}
    >
      <div
        ref={interactions.setSettingsRootNode}
        role="dialog"
        aria-modal="true"
        aria-label={t('settings.breadcrumb.settings', 'Settings')}
        data-app-modal=""
        className="settings-view-shell relative flex size-full min-h-0 min-w-0 overflow-hidden bg-background text-foreground outline-none sm:max-h-[60rem] sm:max-w-[80rem] sm:rounded-2xl sm:border sm:border-border/80 sm:shadow-2xl/40"
      >
        <SettingsSidebar
          settings={model.settings}
          activeSectionId={model.activeSectionId}
          generalGroups={view.generalNavGroups}
          repoSections={view.repoNavSections}
          searchCandidates={navigation.searchCandidates}
          searchInputRef={interactions.searchInputRef}
          // Deep-linked panes/modals own focus; plain entry focuses search.
          searchAutoFocus={model.settingsNavigationTarget == null}
          onBack={interactions.closeSettingsPageWithPromptGuard}
          onSelectSection={actions.scrollToSection}
          onOpenSearchResult={(result) => void actions.openSettingsSearchResult(result)}
        />

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <SettingsHeader
            title={
              // A bot's page is under Bots; its view draws its own crumb below.
              (botIdFromSettingsSectionId(model.activeSectionId) !== null
                ? t('settings.bots.title', 'Bots')
                : navigation.navSections.find((section) => section.id === model.activeSectionId)
                    ?.title) ?? t('settings.breadcrumb.settings', 'Settings')
            }
            subPageTitle={
              model.settingsSearchQuery.trim()
                ? undefined
                : model.activeSectionId === 'general' && model.generalSubPage
                  ? getGeneralSubPageTitle(model.generalSubPage, t)
                  : model.activeSectionId === 'mcp-servers' && model.mcpServerSubPage
                    ? model.mcpServerSubPage.title
                    : undefined
            }
            onParent={() =>
              model.activeSectionId === 'mcp-servers'
                ? model.setMcpServerSubPage(null)
                : void actions.scrollToSection('general')
            }
            onClose={interactions.closeSettingsPageWithPromptGuard}
            hostPicker={
              !model.isWebClient &&
              !isBotsSettingsSection(model.activeSectionId) &&
              shouldShowSettingsHostScopePicker(
                model.settingsHostScope,
                model.runtimeEnvironments
              ) ? (
                <SettingsHostScopePicker
                  scope={model.settingsHostScope}
                  environments={model.runtimeEnvironments}
                  onChoose={model.setSettingsHostChoice}
                />
              ) : null
            }
          />
          <div
            ref={interactions.setContentScrollNode}
            className={cn(
              'min-h-0 flex-1',
              // Why a stable gutter: pages that start or stop scrolling must not shift sideways.
              view.isFocusedShortcutsPane
                ? 'overflow-hidden'
                : 'overflow-y-auto scrollbar-sleek [scrollbar-gutter:stable]'
            )}
          >
            <div
              className={cn(
                'mx-auto flex w-full flex-col gap-6 px-6 pt-5 sm:px-8',
                view.isFocusedShortcutsPane ? 'h-full pb-6' : 'pb-20',
                view.isFocusedSetupGuidePane || view.isWidePluginsPane
                  ? 'max-w-5xl'
                  : 'max-w-[760px]'
              )}
            >
              {navigation.visibleNavSections.length === 0 ? (
                <div className="flex min-h-[24rem] items-center justify-center rounded-2xl border border-dashed border-border/60 bg-card/30 text-sm text-muted-foreground">
                  {t(
                    'auto.components.settings.Settings.noSettingsFoundForQuery',
                    'No settings found for "{{value0}}"',
                    { value0: model.settingsSearchQuery.trim() }
                  )}
                </div>
              ) : (
                <SettingsContentScrollElementProvider value={interactions.contentScrollElement}>
                  <ActiveSettingsSectionProvider value={model.activeSectionId}>
                    {renderAgentsSettingsSection(context, t)}
                    {renderMcpServersSettingsSection(context, t)}
                    {renderAccountsSettingsSection(context, t)}
                    {renderOrchestrationSettingsSection(context, t)}
                    {renderLinearSettingsSection(context, t)}
                    {renderDesktopCapabilitySettingsSections(context, t)}
                    {renderTavroAccountSettingsSection(context, t)}
                    {renderSetupGuideSettingsSection(context, t)}
                    {renderGeneralSettingsSection(context, t)}
                    {renderWorkspaceCleanupSettingsSection(context, t)}
                    {renderIntegrationsSettingsSection(context, t)}
                    {renderBotsSettingsSections(context)}
                    {renderMobileSettingsSection(context, t)}
                    {renderAutomationsSettingsSection(context, t)}
                    {renderArtifactsSettingsSection(context, t)}
                    {renderShareSkillsSettingsSection(context, t)}
                    {renderSharedLinksSettingsSection(context, t)}
                    {renderSessionHistorySettingsSection(context, t)}
                    {renderGitSettingsSection(context, t)}
                    {renderTasksSettingsSection(context, t)}
                    {renderTerminalSettingsSection(context, t)}
                    {renderQuickCommandsSettingsSection(context, t)}
                    {renderBrowserSettingsSection(context, t)}
                    {renderMobileEmulatorSettingsSection(context, t)}
                    {renderFloatingWorkspaceSettingsSection(context, t)}
                    {renderAppearanceSettingsSection(context, t)}
                    {renderChatSettingsSection(context)}
                    {renderInputSettingsSection(context, t)}
                    {renderNotificationsSettingsSection(context, t)}
                    {renderShortcutsSettingsSection(context, t)}
                    {renderStatsSettingsSection(context, t)}
                    {renderServersSettingsSection(context, t)}
                    {renderSshSettingsSection(context, t)}
                    {renderDeveloperPermissionsSettingsSection(context, t)}
                    {renderPrivacySettingsSection(context, t)}
                    {renderAdvancedSettingsSection(context, t)}
                    {renderDevSettingsSection(context, t)}
                    {renderExperimentalSettingsSection(context, t)}
                    {renderPluginsSettingsSection(context)}
                    {renderProjectSettingsSections(context, t)}
                  </ActiveSettingsSectionProvider>
                </SettingsContentScrollElementProvider>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
