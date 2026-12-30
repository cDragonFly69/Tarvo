export type SettingsIaGroupId = 'general' | 'agents' | 'development' | 'system'

export type SettingsIaGroupDefinition = {
  id: SettingsIaGroupId
  titleKey: string
  titleDefault: string
}

export type SettingsIaEntryId =
  | 'general'
  | 'appearance'
  | 'chat'
  | 'shortcuts'
  | 'agents'
  | 'accounts'
  | 'mcp-servers'
  | 'bots'
  | 'network-proxy'
  | 'git'
  | 'terminal'
  | 'ssh'
  | 'integrations'
  | 'tavro-account'
  | 'advanced'

export type SettingsIaEntryDefinition = {
  id: SettingsIaEntryId
  group: SettingsIaGroupId
  titleKey: string
  titleDefault: string
  descriptionKey: string
  descriptionDefault: string
  /** Legacy panes rendered inside this entry, in display order. */
  childIds: readonly string[]
}

export const SETTINGS_IA_GROUPS: readonly SettingsIaGroupDefinition[] = [
  {
    id: 'general',
    titleKey: 'settings.ia.group.general',
    titleDefault: 'General'
  },
  {
    id: 'agents',
    titleKey: 'settings.ia.group.agents',
    titleDefault: 'Agents & AI'
  },
  {
    id: 'development',
    titleKey: 'settings.ia.group.development',
    titleDefault: 'Development & Connections'
  },
  {
    id: 'system',
    titleKey: 'settings.ia.group.system',
    titleDefault: 'Account & System'
  }
]

export const SETTINGS_IA_ENTRIES: readonly SettingsIaEntryDefinition[] = [
  {
    id: 'general',
    group: 'general',
    titleKey: 'settings.ia.entries.general.title',
    titleDefault: 'General',
    descriptionKey: 'settings.ia.entries.general.description',
    descriptionDefault: 'Language, workspace defaults, updates, and maintenance.',
    childIds: ['general']
  },
  {
    id: 'appearance',
    group: 'general',
    titleKey: 'settings.ia.entries.appearance.title',
    titleDefault: 'Appearance & notifications',
    descriptionKey: 'settings.ia.entries.appearance.description',
    descriptionDefault: 'Theme, layout, notifications, and floating workspace.',
    childIds: ['appearance', 'notifications', 'floating-workspace']
  },
  {
    id: 'chat',
    group: 'general',
    titleKey: 'settings.ia.entries.chat.title',
    titleDefault: 'Chat & input',
    descriptionKey: 'settings.ia.entries.chat.description',
    descriptionDefault: 'How chats look, behave, and accept input.',
    childIds: ['chat', 'input']
  },
  {
    id: 'shortcuts',
    group: 'general',
    titleKey: 'settings.ia.entries.shortcuts.title',
    titleDefault: 'Shortcuts',
    descriptionKey: 'settings.ia.entries.shortcuts.description',
    descriptionDefault: 'Keyboard shortcuts for common actions.',
    childIds: ['shortcuts']
  },
  {
    id: 'agents',
    group: 'agents',
    titleKey: 'settings.ia.entries.agents.title',
    titleDefault: 'Agents',
    descriptionKey: 'settings.ia.entries.agents.description',
    descriptionDefault: 'Agent defaults, orchestration, computer use, voice, and session search.',
    childIds: ['agents', 'orchestration', 'computer-use', 'voice', 'session-history']
  },
  {
    id: 'accounts',
    group: 'agents',
    titleKey: 'settings.ia.entries.accounts.title',
    titleDefault: 'AI provider accounts',
    descriptionKey: 'settings.ia.entries.accounts.description',
    descriptionDefault:
      'Optional account switching and usage setup for Claude, Codex, Antigravity, OpenCode Go, MiniMax, and Grok.',
    childIds: ['accounts']
  },
  {
    id: 'mcp-servers',
    group: 'agents',
    titleKey: 'settings.ia.entries.mcp-servers.title',
    titleDefault: 'MCP & plugins',
    descriptionKey: 'settings.ia.entries.mcp-servers.description',
    descriptionDefault: 'MCP servers your agents can use, plus installed Tavro plugins.',
    childIds: ['mcp-servers', 'plugins']
  },
  {
    id: 'bots',
    group: 'agents',
    titleKey: 'settings.ia.entries.bots.title',
    titleDefault: 'Tbots & automation',
    descriptionKey: 'settings.ia.entries.bots.description',
    descriptionDefault: 'Tbots, automations, and scheduled agent work.',
    childIds: ['bots', 'automations']
  },
  {
    id: 'network-proxy',
    group: 'development',
    titleKey: 'settings.ia.entries.network-proxy.title',
    titleDefault: 'Network & proxy',
    descriptionKey: 'settings.ia.entries.network-proxy.description',
    descriptionDefault:
      'Proxy settings for Tavro, managed network routing, and in-app CLI downloads.',
    childIds: []
  },
  {
    id: 'git',
    group: 'development',
    titleKey: 'settings.ia.entries.git.title',
    titleDefault: 'Git & workspaces',
    descriptionKey: 'settings.ia.entries.git.description',
    descriptionDefault: 'Source control, AI commit settings, and workspace cleanup.',
    childIds: ['git', 'workspace-cleanup']
  },
  {
    id: 'terminal',
    group: 'development',
    titleKey: 'settings.ia.entries.terminal.title',
    titleDefault: 'Terminal',
    descriptionKey: 'settings.ia.entries.terminal.description',
    descriptionDefault: 'Shell, terminal appearance, and saved quick commands.',
    childIds: ['terminal', 'quick-commands']
  },
  {
    id: 'ssh',
    group: 'development',
    titleKey: 'settings.ia.entries.ssh.title',
    titleDefault: 'Remote hosts',
    descriptionKey: 'settings.ia.entries.ssh.description',
    descriptionDefault: 'SSH hosts and remote Tavro servers.',
    childIds: ['ssh', 'servers']
  },
  {
    id: 'integrations',
    group: 'development',
    titleKey: 'settings.ia.entries.integrations.title',
    titleDefault: 'Integrations & task sources',
    descriptionKey: 'settings.ia.entries.integrations.description',
    descriptionDefault: 'GitHub, GitLab, task sources, and connected provider setup.',
    childIds: ['integrations', 'tasks', 'linear']
  },
  {
    id: 'tavro-account',
    group: 'system',
    titleKey: 'settings.ia.entries.tavro-account.title',
    titleDefault: 'Tavro account & usage',
    descriptionKey: 'settings.ia.entries.tavro-account.description',
    descriptionDefault: 'Account sign-in, stats, usage, artifacts, and sharing.',
    childIds: ['tavro-account', 'stats', 'artifacts', 'share-skills', 'shared-links']
  },
  {
    id: 'advanced',
    group: 'system',
    titleKey: 'settings.ia.entries.advanced.title',
    titleDefault: 'Privacy & advanced',
    descriptionKey: 'settings.ia.entries.advanced.description',
    descriptionDefault:
      'Permissions, diagnostics, advanced compatibility, experiments, and low-frequency tools.',
    childIds: [
      'developer-permissions',
      'privacy',
      'advanced',
      'experimental',
      'mobile',
      'browser',
      'mobile-emulator',
      'dev'
    ]
  }
]

export const SETTINGS_IA_LOW_FREQUENCY_CHILD_IDS = ['mobile', 'browser', 'mobile-emulator'] as const

const IA_ENTRY_BY_ID = new Map<string, SettingsIaEntryDefinition>(
  SETTINGS_IA_ENTRIES.map((entry) => [entry.id, entry])
)
const IA_GROUP_BY_ID = new Map<string, SettingsIaGroupDefinition>(
  SETTINGS_IA_GROUPS.map((group) => [group.id, group])
)
const IA_ENTRY_BY_CHILD_ID = new Map<string, SettingsIaEntryDefinition>()
for (const entry of SETTINGS_IA_ENTRIES) {
  for (const childId of entry.childIds) {
    IA_ENTRY_BY_CHILD_ID.set(childId, entry)
  }
}

export type SettingsIaSectionRedirect = {
  sectionId: SettingsIaEntryId
  /** Legacy child anchor inside the merged page, when it has its own section. */
  anchor?: string
  generalSubPage?: 'setup-guide'
}

const IA_SECTION_REDIRECTS = new Map<string, SettingsIaSectionRedirect>()
for (const entry of SETTINGS_IA_ENTRIES) {
  for (const childId of entry.childIds) {
    if (childId !== entry.id) {
      IA_SECTION_REDIRECTS.set(childId, { sectionId: entry.id, anchor: childId })
    }
  }
}
IA_SECTION_REDIRECTS.set('setup-guide', {
  sectionId: 'general',
  anchor: 'setup-guide',
  generalSubPage: 'setup-guide'
})

export function getSettingsIaEntry(id: string): SettingsIaEntryDefinition | undefined {
  return IA_ENTRY_BY_ID.get(id)
}

export function getSettingsIaGroup(id: string): SettingsIaGroupDefinition | undefined {
  return IA_GROUP_BY_ID.get(id)
}

export function getSettingsIaEntryForChild(childId: string): SettingsIaEntryDefinition | undefined {
  return IA_ENTRY_BY_CHILD_ID.get(childId)
}

export function isSettingsIaSectionId(id: string): id is SettingsIaEntryId {
  return IA_ENTRY_BY_ID.has(id)
}

export function getSettingsIaSectionRedirect(sectionId: string): SettingsIaSectionRedirect | null {
  return IA_SECTION_REDIRECTS.get(sectionId) ?? null
}

export function resolveSettingsIaSectionRedirect(
  sectionId: string
): SettingsIaSectionRedirect | null {
  return getSettingsIaSectionRedirect(sectionId)
}

export function resolveSettingsIaChildAnchor(
  parentSectionId: string,
  childId: string
): string | null {
  const entry = IA_ENTRY_BY_ID.get(parentSectionId)
  if (!entry || !entry.childIds.includes(childId)) {
    return null
  }
  return childId
}
