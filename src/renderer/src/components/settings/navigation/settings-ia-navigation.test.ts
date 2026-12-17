import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { buildSettingsNavigationMetadata } from './useSettingsNavigationMetadata'
import { buildSettingsSearchResults, rankSettingsSearchResults } from './settings-search-results'
import type { SettingsNavSection } from './settings-navigation-types'
import { getSettingsSectionSearchEntries } from '../search/settings-search'
import { buildCmdJSettingsResults, rankCmdJMiddleResults } from '@/components/cmd-j/palette-results'
import { pickSettingsNavInstallStatus } from './use-settings-navigation-model'

function buildSections(): SettingsNavSection[] {
  return buildSettingsNavigationMetadata({
    isMac: true,
    isWindows: false,
    isWebClient: false,
    isDev: false,
    isLinearConnected: false,
    mcpServersAvailable: true,
    repos: []
  })
}

function search(sections: readonly SettingsNavSection[], query: string) {
  const results = buildSettingsSearchResults(sections, () => undefined)
  return rankSettingsSearchResults(query, results)
}

describe('settings IA navigation metadata', () => {
  beforeAll(async () => {
    await setRendererUiLanguage('en')
  })

  afterAll(async () => {
    await setRendererUiLanguage('en')
  })

  it('emits exactly the 15 IA entries grouped into four sidebar groups', () => {
    const sections = buildSections()
    expect(sections.map((section) => section.id)).toEqual([
      'general',
      'appearance',
      'chat',
      'shortcuts',
      'agents',
      'accounts',
      'mcp-servers',
      'bots',
      'network-proxy',
      'git',
      'terminal',
      'ssh',
      'integrations',
      'tavro-account',
      'advanced'
    ])
    expect(new Set(sections.map((section) => section.group))).toEqual(
      new Set(['general', 'agents', 'development', 'system'])
    )
    const byId = new Map(sections.map((section) => [section.id, section]))
    expect(byId.get('appearance')?.childIds).toEqual([
      'appearance',
      'notifications',
      'floating-workspace'
    ])
    expect(byId.get('agents')?.childIds).toEqual([
      'agents',
      'orchestration',
      'computer-use',
      'voice',
      'session-history'
    ])
    expect(byId.get('advanced')?.childIds).toEqual([
      'developer-permissions',
      'privacy',
      'advanced',
      'experimental',
      'mobile',
      'browser',
      'mobile-emulator'
    ])
    expect(byId.get('network-proxy')?.childIds).toEqual([])
    expect(byId.get('network-proxy')?.searchEntries.length).toBeGreaterThan(0)
  })

  it('keeps child search entries reachable through the merged pane', () => {
    const sections = buildSections()
    const appearance = sections.find((section) => section.id === 'appearance')!
    const entries = getSettingsSectionSearchEntries(appearance)
    expect(entries.some((entry) => entry.title === 'Notifications')).toBe(true)
    expect(entries.some((entry) => entry.targetSectionId === 'notifications')).toBe(true)
  })

  it.each([
    ['voice', 'agents', 'voice'],
    ['quick commands', 'terminal', 'quick-commands'],
    ['ssh', 'ssh', 'ssh'],
    ['workspace cleanup', 'git', 'workspace-cleanup'],
    ['network proxy', 'network-proxy', 'settings-title:Network proxy'],
    ['stats', 'tavro-account', 'stats'],
    ['macOS permissions', 'advanced', 'developer-permissions'],
    ['experimental', 'advanced', 'experimental']
  ])('finds %s in its merged entry and child anchor', (query, sectionId, targetId) => {
    const results = search(buildSections(), query)
    expect(
      results.some((result) => result.section.id === sectionId && result.targetId === targetId)
    ).toBe(true)
  })

  it('finds legacy Chinese keywords after switching to the zh catalog', async () => {
    await setRendererUiLanguage('zh')
    const sections = buildSections()
    for (const [query, sectionId, targetId] of [
      ['语音', 'agents', 'voice'],
      ['快捷命令', 'terminal', 'quick-commands'],
      ['SSH', 'ssh', 'ssh'],
      ['工作区清理', 'git', 'workspace-cleanup'],
      ['网络代理', 'network-proxy', 'settings-title:网络代理'],
      ['统计', 'tavro-account', 'stats'],
      ['macOS 权限', 'advanced', 'developer-permissions'],
      ['实验性', 'advanced', 'experimental']
    ] as const) {
      const results = search(sections, query)
      expect(
        results.some((result) => result.section.id === sectionId && result.targetId === targetId),
        `query ${query}`
      ).toBe(true)
    }
  })

  it('keeps Cmd+J results unique per first-level entry and resolves merged aliases to child anchors', () => {
    const sections = buildSections()
    const results = buildCmdJSettingsResults(sections)
    for (const section of sections) {
      expect(
        section.searchEntries.every((entry) => entry.targetSectionId !== section.id),
        section.id
      ).toBe(true)
      const directResults = results.filter(
        (result) => result.sectionId === section.id && !result.targetSectionId
      )
      expect(directResults, section.id).toHaveLength(1)
    }
    for (const [query, sectionId, targetSectionId] of [
      ['dictation', 'agents', 'voice'],
      ['phone', 'advanced', 'mobile'],
      ['telemetry', 'advanced', 'privacy'],
      ['usage', 'tavro-account', 'stats']
    ] as const) {
      const ranked = rankCmdJMiddleResults({ query, settingsResults: results, actionResults: [] })
      expect(
        ranked.some(
          (result) =>
            result.kind === 'settings' &&
            result.sectionId === sectionId &&
            result.targetSectionId === targetSectionId
        ),
        `query ${query}`
      ).toBe(true)
    }
  })

  it('aggregates install status by priority across merged children', () => {
    expect(pickSettingsNavInstallStatus([undefined, 'install', 'checking'])).toBe('checking')
    expect(pickSettingsNavInstallStatus(['install', 'installed', 'checking'])).toBe('installed')
    expect(pickSettingsNavInstallStatus(['installed', 'update-available'])).toBe('update-available')
    expect(pickSettingsNavInstallStatus(['update-available', 'needs-attention', 'installed'])).toBe(
      'needs-attention'
    )
    expect(pickSettingsNavInstallStatus([undefined])).toBeUndefined()
  })
})
