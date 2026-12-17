import { describe, expect, it } from 'vitest'
import {
  SETTINGS_IA_ENTRIES,
  SETTINGS_IA_GROUPS,
  resolveSettingsIaSectionRedirect,
  type SettingsIaEntryId
} from './settings-ia-layout'
import {
  getSettingsSectionId,
  resolveSettingsNavigationMcpServerId,
  resolveSettingsNavigationTarget
} from './settings-navigation-foundations'
import { resolveGeneralSubPage } from '../general/general-sub-pages'

const LEGACY_REDIRECTS: Record<string, [SettingsIaEntryId, string]> = {
  notifications: ['appearance', 'notifications'],
  'floating-workspace': ['appearance', 'floating-workspace'],
  input: ['chat', 'input'],
  orchestration: ['agents', 'orchestration'],
  'computer-use': ['agents', 'computer-use'],
  voice: ['agents', 'voice'],
  'session-history': ['agents', 'session-history'],
  plugins: ['mcp-servers', 'plugins'],
  automations: ['bots', 'automations'],
  'workspace-cleanup': ['git', 'workspace-cleanup'],
  'quick-commands': ['terminal', 'quick-commands'],
  servers: ['ssh', 'servers'],
  tasks: ['integrations', 'tasks'],
  linear: ['integrations', 'linear'],
  stats: ['tavro-account', 'stats'],
  artifacts: ['tavro-account', 'artifacts'],
  'share-skills': ['tavro-account', 'share-skills'],
  'shared-links': ['tavro-account', 'shared-links'],
  'developer-permissions': ['advanced', 'developer-permissions'],
  privacy: ['advanced', 'privacy'],
  experimental: ['advanced', 'experimental'],
  mobile: ['advanced', 'mobile'],
  browser: ['advanced', 'browser'],
  'mobile-emulator': ['advanced', 'mobile-emulator'],
  dev: ['advanced', 'dev'],
  'setup-guide': ['general', 'setup-guide']
}

describe('settings IA layout', () => {
  it('defines five groups worth of entries as four sidebar groups plus projects', () => {
    expect(SETTINGS_IA_GROUPS.map((group) => group.id)).toEqual([
      'general',
      'agents',
      'development',
      'system'
    ])
    expect(SETTINGS_IA_ENTRIES).toHaveLength(15)
    const byGroup = Object.fromEntries(
      SETTINGS_IA_GROUPS.map((group) => [
        group.id,
        SETTINGS_IA_ENTRIES.filter((entry) => entry.group === group.id).map((entry) => entry.id)
      ])
    )
    expect(byGroup).toEqual({
      general: ['general', 'appearance', 'chat', 'shortcuts'],
      agents: ['agents', 'accounts', 'mcp-servers', 'bots'],
      development: ['network-proxy', 'git', 'terminal', 'ssh', 'integrations'],
      system: ['tavro-account', 'advanced']
    })
    expect(new Set(SETTINGS_IA_ENTRIES.map((entry) => entry.id)).size).toBe(15)
  })

  it.each(Object.entries(LEGACY_REDIRECTS))(
    'redirects legacy section %s to %s / %s',
    (legacyId, [parentId, anchor]) => {
      expect(resolveSettingsIaSectionRedirect(legacyId)).toEqual({
        sectionId: parentId,
        anchor,
        ...(legacyId === 'setup-guide' ? { generalSubPage: 'setup-guide' } : {})
      })
      expect(getSettingsSectionId(legacyId as never, null, new Map())).toBe(parentId)
    }
  )

  it('keeps merged child anchors out of bot pages and MCP server sub-pages', () => {
    const repos = new Map<string, string>()
    expect(getSettingsSectionId('bots', null, repos, 'automations')).toBe('bots')
    expect(
      resolveSettingsNavigationTarget(
        { pane: 'bots', repoId: null, sectionId: 'automations' },
        repos
      )
    ).toEqual({
      sectionId: 'bots',
      scrollTargetId: 'automations',
      generalSubPage: undefined
    })
    expect(getSettingsSectionId('bots', null, repos, 'real-bot-id')).toBe('bot-real-bot-id')
    expect(
      resolveSettingsNavigationTarget(
        { pane: 'bots', repoId: null, sectionId: 'real-bot-id' },
        repos
      )
    ).toEqual({
      sectionId: 'bot-real-bot-id',
      scrollTargetId: 'bot-real-bot-id',
      generalSubPage: undefined
    })
    expect(
      resolveSettingsNavigationTarget(
        { pane: 'mcp-servers', repoId: null, sectionId: 'plugins' },
        repos
      )
    ).toEqual({
      sectionId: 'mcp-servers',
      scrollTargetId: 'plugins',
      generalSubPage: undefined
    })
    expect(resolveSettingsNavigationMcpServerId('mcp-servers', 'plugins')).toBeNull()
    expect(resolveSettingsNavigationMcpServerId('mcp-servers', 'real-server')).toBe('real-server')
  })

  it('resolves legacy deep links to the merged pane and its child anchor', () => {
    const repos = new Map<string, string>()
    expect(resolveSettingsNavigationTarget({ pane: 'plugins', repoId: null }, repos)).toEqual({
      sectionId: 'mcp-servers',
      scrollTargetId: 'plugins',
      generalSubPage: undefined
    })
    expect(resolveSettingsNavigationTarget({ pane: 'servers', repoId: null }, repos)).toEqual({
      sectionId: 'ssh',
      scrollTargetId: 'servers',
      generalSubPage: undefined
    })
    expect(resolveSettingsNavigationTarget({ pane: 'setup-guide', repoId: null }, repos)).toEqual({
      sectionId: 'general',
      scrollTargetId: 'setup-guide',
      generalSubPage: 'setup-guide'
    })
    expect(
      resolveSettingsNavigationTarget({ pane: 'servers', repoId: null, sectionId: 'env-1' }, repos)
    ).toEqual({
      sectionId: 'ssh',
      scrollTargetId: 'env-1',
      generalSubPage: undefined
    })
    expect(resolveGeneralSubPage('setup-guide')).toBe('setup-guide')
  })
})
