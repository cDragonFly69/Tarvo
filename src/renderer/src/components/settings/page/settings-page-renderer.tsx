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
import { renderSettingsIaSections } from './settings-ia-section-renderers'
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
          // Match T3 Code: do not auto-focus the search box on open (avoids stray focus border).
          searchAutoFocus={false}
          onBack={interactions.closeSettingsPageWithPromptGuard}
          onSelectSection={actions.scrollToSection}
          onOpenSearchResult={(result) => void actions.openSettingsSearchResult(result)}
        />

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <SettingsHeader
            title={
              // A bot's page is under Bots; its view draws its own crumb below.
              (botIdFromSettingsSectionId(model.activeSectionId) !== null
                ? t('settings.bots.title', 'Tbots')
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
                'mx-auto flex w-full flex-col gap-6 px-6 pt-6 sm:px-8',
                view.isFocusedShortcutsPane ? 'h-full pb-6' : 'pb-16',
                view.isFocusedSetupGuidePane || view.isWidePluginsPane ? 'max-w-5xl' : 'max-w-4xl'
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
                    {renderSettingsIaSections(context, t)}
                    {renderBotsSettingsSections(context)}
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
