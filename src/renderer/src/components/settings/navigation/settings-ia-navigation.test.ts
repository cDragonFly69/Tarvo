import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { buildSettingsNavigationMetadata } from './useSettingsNavigationMetadata'
import { buildSettingsSearchResults, rankSettingsSearchResults } from './settings-search-results'
import type { SettingsNavSection } from './settings-navigation-types'
import { getSettingsSectionSearchEntries } from '../search/settings-search'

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
    ['network proxy', 'network-proxy', 'network-proxy'],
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
      ['网络代理', 'network-proxy', 'network-proxy'],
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
})
