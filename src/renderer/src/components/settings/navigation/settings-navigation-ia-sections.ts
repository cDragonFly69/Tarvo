import {
  Blocks,
  Bot as BotIcon,
  Cable,
  CircleUserRound,
  GitBranch,
  Keyboard,
  MessageSquare,
  Network,
  Palette,
  Plug,
  SlidersHorizontal,
  SquareTerminal,
  UserCog,
  Wrench
} from 'lucide-react'
import { TbotsIcon } from '@/components/icons/TbotsIcon'
import type { Translate } from '@/i18n/use-translate'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { SettingsSearchEntry } from '../search/settings-search'
import { getSettingsSectionSearchEntries } from '../search/settings-search'
import { getNetworkProxyPaneSearchEntries } from '@/components/settings/advanced/advanced-search'
import type { SettingsNavSection } from './settings-navigation-types'
import type { SettingsNavigationBuildOptions } from './settings-navigation-build-options'
import {
  buildCapabilitySettingsSections,
  buildSetupSettingsSections
} from './settings-navigation-capability-sections'
import {
  buildBotSettingsSections,
  buildBotsPageSettingsSections
} from './settings-navigation-bots-sections'
import {
  buildProjectSettingsSections,
  buildRemoteSettingsSections
} from './settings-navigation-remote-sections'
import { buildInterfaceSettingsSections } from './settings-navigation-interface-sections'
import { buildWorkflowSettingsSections } from './settings-navigation-workflow-sections'
import { SETTINGS_IA_ENTRIES, type SettingsIaEntryId } from './settings-ia-layout'

const IA_ENTRY_ICONS: Record<SettingsIaEntryId, SettingsNavSection['icon']> = {
  general: SlidersHorizontal,
  appearance: Palette,
  chat: MessageSquare,
  shortcuts: Keyboard,
  agents: BotIcon,
  accounts: UserCog,
  'mcp-servers': Plug,
  bots: TbotsIcon,
  'network-proxy': Network,
  git: GitBranch,
  terminal: SquareTerminal,
  ssh: Cable,
  integrations: Blocks,
  'tavro-account': CircleUserRound,
  advanced: Wrench
}

export function buildIaSettingsSections(
  options: SettingsNavigationBuildOptions,
  terminalPaneSearchEntries: SettingsNavSection['searchEntries'],
  runtimeEnvironmentsSearchEntry: SettingsNavSection['searchEntries'][number],
  reposById: ReadonlyMap<string, Repo>,
  t?: Translate
): SettingsNavSection[] {
  const atomicSections = [
    ...buildCapabilitySettingsSections(options, t),
    ...buildSetupSettingsSections(options, t),
    ...buildBotsPageSettingsSections(options),
    ...buildWorkflowSettingsSections(options, terminalPaneSearchEntries, t),
    ...buildInterfaceSettingsSections(options, t),
    ...buildRemoteSettingsSections(options, runtimeEnvironmentsSearchEntry, t)
  ]
  const atomicById = new Map(atomicSections.map((section) => [section.id, section] as const))
  const iaSections = SETTINGS_IA_ENTRIES.flatMap((entry) =>
    buildMergedIaSection(
      entry.id,
      entry.group,
      entry.titleKey,
      entry.titleDefault,
      entry.descriptionKey,
      entry.descriptionDefault,
      entry.childIds,
      atomicById,
      t
    )
  )
  return [
    ...iaSections,
    // Per-bot pages stay routable for deep links without adding rows to the five-group sidebar.
    ...buildBotSettingsSections(options),
    ...buildProjectSettingsSections(options, reposById, t)
  ]
}

function buildMergedIaSection(
  id: SettingsIaEntryId,
  group: string,
  titleKey: string,
  titleDefault: string,
  descriptionKey: string,
  descriptionDefault: string,
  declaredChildIds: readonly string[],
  atomicById: ReadonlyMap<string, SettingsNavSection>,
  t?: Translate
): SettingsNavSection[] {
  if (id === 'network-proxy') {
    return [
      {
        id,
        title: t ? t(titleKey, titleDefault) : titleDefault,
        description: t ? t(descriptionKey, descriptionDefault) : descriptionDefault,
        icon: IA_ENTRY_ICONS[id],
        searchEntries: getNetworkProxyPaneSearchEntries(),
        group,
        childIds: [],
        childSearchEntries: {}
      }
    ]
  }
  const childSections = declaredChildIds
    .map((childId) => atomicById.get(childId))
    .filter((section): section is SettingsNavSection => section !== undefined)
  if (childSections.length === 0) {
    return []
  }
  const primary = atomicById.get(id)
  const seenTitles = new Set<string>()
  const searchEntries: SettingsSearchEntry[] = []
  const childSearchEntries: Record<string, SettingsSearchEntry[]> = {}
  const pushEntry = (entry: SettingsSearchEntry): void => {
    if (seenTitles.has(entry.title)) {
      return
    }
    seenTitles.add(entry.title)
    searchEntries.push(entry)
  }
  for (const child of childSections) {
    const fullEntries = getSettingsSectionSearchEntries(child)
    childSearchEntries[child.id] = fullEntries
    fullEntries.forEach((entry, index) => {
      if (index === 0 && child.id !== id) {
        pushEntry({ ...entry, targetSectionId: child.id })
      } else {
        pushEntry(entry)
      }
    })
  }
  return [
    {
      id,
      title: t ? t(titleKey, titleDefault) : titleDefault,
      description: t ? t(descriptionKey, descriptionDefault) : descriptionDefault,
      icon: IA_ENTRY_ICONS[id],
      searchEntries,
      group,
      badge: primary?.badge,
      childIds: childSections.map((section) => section.id),
      childSearchEntries
    }
  ]
}
