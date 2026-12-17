import { SlidersHorizontal } from 'lucide-react'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { SettingsHeader } from './navigation/SettingsHeader'
import { SettingsSidebar } from './navigation/SettingsSidebar'
import { SETTINGS_IA_GROUPS } from './navigation/settings-ia-layout'
import { buildSettingsSearchResults } from './navigation/settings-search-results'
import { buildSettingsNavigationMetadata } from './navigation/useSettingsNavigationMetadata'
import { ActiveSettingsSectionProvider, SettingsSection } from './section-layout/SettingsSection'
import { GeneralPane } from './general/GeneralPane'
import { NetworkProxySettingsPanel } from './page/settings-ia-connection-section-renderers'
import type { Translate } from '@/i18n/use-translate'
import { setProxyCliInstallSnapshotForPreview } from '@/lib/agent-cli-install/proxy-cli-install-store'

const DEFAULT_SETTINGS = getDefaultSettings('/home/fixture')

function buildFixtureNavigation(t: Translate) {
  const sections = buildSettingsNavigationMetadata(
    {
      isMac: true,
      isWindows: false,
      isWebClient: false,
      isDev: false,
      isLinearConnected: true,
      mcpServersAvailable: true,
      botsEnabled: true,
      repos: []
    },
    t
  )
  const searchCandidates = buildSettingsSearchResults(sections, () => undefined)
  return { sections, searchCandidates }
}

function stubFixtureApis(): void {
  const api = window.api as unknown as Record<string, unknown>
  const gh = ((api.gh as Record<string, unknown> | undefined) ?? {}) as Record<string, unknown>
  api.gh = {
    ...gh,
    checkTavroStarred: async () => false,
    starTavro: async () => false
  }
  const starNag = ((api.starNag as Record<string, unknown> | undefined) ?? {}) as Record<
    string,
    unknown
  >
  api.starNag = { ...starNag, complete: async () => undefined }
  api.updater = {
    ...(api.updater as Record<string, unknown> | undefined),
    getVersion: async () => '1.5.0',
    check: async () => undefined
  }
  const settingsApi = ((api.settings as Record<string, unknown> | undefined) ?? {}) as Record<
    string,
    unknown
  >
  api.settings = {
    ...settingsApi,
    managedNetwork: {
      get: async () => ({
        revision: 1,
        protectionActive: false,
        settings: {
          strictProxy: false,
          proxyUrl: '',
          blockedHosts: [],
          claudeProxy: { mode: 'auto', url: '' }
        }
      }),
      save: async (payload: { settings: unknown }) => ({
        revision: 2,
        protectionActive: false,
        settings: payload.settings
      }),
      connections: async () => ({ connections: [], snapshot: { revision: 1, entries: [] } })
    }
  }
  api.proxyCliInstall = {
    getSnapshot: async () => ({
      revision: 1,
      entries: [
        {
          agent: 'claude',
          supported: true,
          unavailableReason: null,
          installed: true,
          installedVersion: '2.1.339',
          program: '/Users/fixture/.local/bin/claude',
          operation: null
        },
        {
          agent: 'codex',
          supported: true,
          unavailableReason: null,
          installed: false,
          installedVersion: null,
          program: null,
          operation: null
        }
      ]
    }),
    install: async () => ({ revision: 1, entries: [] }),
    cancel: async () => ({ revision: 1, entries: [] }),
    onSnapshotChanged: () => () => {}
  }
  setProxyCliInstallSnapshotForPreview({
    revision: 1,
    entries: [
      {
        agent: 'claude',
        supported: true,
        unavailableReason: null,
        installed: true,
        installedVersion: '2.1.339',
        program: '/Users/fixture/.local/bin/claude',
        operation: null
      },
      {
        agent: 'codex',
        supported: true,
        unavailableReason: null,
        installed: false,
        installedVersion: null,
        program: null,
        operation: null
      }
    ]
  })
}

function SettingsIaShowcase({
  activeSectionId,
  children
}: {
  activeSectionId: string
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const { sections, searchCandidates } = buildFixtureNavigation(t)
  const groups = SETTINGS_IA_GROUPS.map((group) => ({
    id: group.id,
    title: t(group.titleKey, group.titleDefault),
    sections: sections.filter((section) => section.group === group.id)
  })).filter((group) => group.sections.length > 0)
  const activeSection = sections.find((section) => section.id === activeSectionId)
  const repoSections = [
    {
      id: 'repo-fixture',
      title: 'Tavro Workspace',
      icon: SlidersHorizontal
    }
  ]
  return (
    <div className="settings-view-shell flex h-[760px] w-[1120px] overflow-hidden rounded-2xl border border-border/80 bg-background text-foreground shadow-2xl/30">
      <SettingsSidebar
        activeSectionId={activeSectionId}
        settings={DEFAULT_SETTINGS}
        generalGroups={groups}
        repoSections={repoSections}
        searchCandidates={searchCandidates}
        onBack={() => {}}
        onSelectSection={() => {}}
        onOpenSearchResult={() => {}}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SettingsHeader
          title={activeSection?.title ?? t('settings.breadcrumb.settings', 'Settings')}
          onParent={() => {}}
          onClose={() => {}}
        />
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek">
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 pt-6 pb-10 sm:px-8">
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

function GeneralPagePreview(): React.JSX.Element | null {
  const settings = useAppStore((state) => state.settings)
  if (!settings) {
    return null
  }
  return (
    <ActiveSettingsSectionProvider value="general">
      <GeneralPane
        settings={settings}
        updateSettings={() => {}}
        updateSettingsOrThrow={async () => {}}
        fontSuggestions={[]}
        onRequestFontSuggestions={() => {}}
        onSelectSubPage={() => {}}
        wslSupportedPlatform={false}
        wslAvailable={false}
        wslDistros={[]}
        wslCapabilitiesLoading={false}
      />
    </ActiveSettingsSectionProvider>
  )
}

function NetworkProxyPagePreview(): React.JSX.Element | null {
  const settings = useAppStore((state) => state.settings)
  const { sections } = buildFixtureNavigation(useTranslate())
  const section = sections.find((entry) => entry.id === 'network-proxy')
  if (!settings || !section) {
    return null
  }
  return (
    <ActiveSettingsSectionProvider value="network-proxy">
      <SettingsSection
        id="network-proxy"
        title={section.title}
        description={section.description}
        searchEntries={[]}
      >
        <NetworkProxySettingsPanel settings={settings} updateSettings={() => {}} />
      </SettingsSection>
    </ActiveSettingsSectionProvider>
  )
}

const store = {
  settings: { ...DEFAULT_SETTINGS, uiLanguage: 'zh' as const }
}

export const general = defineFixture({
  width: 1152,
  store: store as never,
  setup: stubFixtureApis,
  render: () => (
    <SettingsIaShowcase activeSectionId="general">
      <GeneralPagePreview />
    </SettingsIaShowcase>
  )
})

export const networkProxy = defineFixture({
  width: 1152,
  store: store as never,
  setup: stubFixtureApis,
  render: () => (
    <SettingsIaShowcase activeSectionId="network-proxy">
      <NetworkProxyPagePreview />
    </SettingsIaShowcase>
  )
})
