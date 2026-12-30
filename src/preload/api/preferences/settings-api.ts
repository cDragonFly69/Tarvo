import type { KeybindingActionId, KeybindingFileSnapshot } from '../../../shared/keybindings/types'
import type {
  WarpThemeImportPreview,
  WarpThemeImportSource
} from '../../../shared/terminal-themes/terminal-custom-themes'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { ProxyProbeResult } from '../../../shared/network/network-proxy'
import type {
  ClaudeLeakHealthReport,
  ClaudeProxyGuardState,
  ClaudeSameIpSwitchAlert,
  ManagedNetworkState,
  ManagedNetworkStatus,
  NetworkScope,
  NetworkSnapshot
} from '../../../shared/network/managed-network'
import type {
  TerminalConfigImportPreview,
  TerminalConfigImportSource
} from '../../../shared/terminal/appearance/terminal-config-import-preview'

export type SettingsApi = {
  managedNetwork?: {
    get: () => Promise<ManagedNetworkStatus>
    save: (state: ManagedNetworkState) => Promise<ManagedNetworkStatus>
    requireClaudeStrictProxy?: (required: boolean) => Promise<ManagedNetworkStatus>
    healthCheck: (revision?: number, secret?: string) => Promise<ClaudeLeakHealthReport>
    restoreClaudeNode?: (revision: number, secret?: string) => Promise<boolean>
    getClaudeProxyGuardState?: () => Promise<ClaudeProxyGuardState>
    recheckClaudeProxyGuard?: () => Promise<ClaudeProxyGuardState>
    trustClaudeProxyEgress?: () => Promise<ClaudeProxyGuardState>
    switchClaudeProxyToSystem?: (suggestedUrl?: string) => Promise<ClaudeProxyGuardState>
    clearClaudeProxyBlockedLog?: () => Promise<ClaudeProxyGuardState>
    onClaudeProxyGuardChange?: (callback: (state: ClaudeProxyGuardState) => void) => () => void
    getClaudeSameIpSwitchAlert?: () => Promise<ClaudeSameIpSwitchAlert | null>
    dismissClaudeSameIpSwitchAlert?: () => Promise<ClaudeSameIpSwitchAlert | null>
    onClaudeSameIpSwitch?: (callback: (alert: ClaudeSameIpSwitchAlert | null) => void) => () => void
    probeProxy: (input?: { candidateUrl?: string }) => Promise<ProxyProbeResult>
    connections: (scope: NetworkScope) => Promise<NetworkSnapshot>
  }
  get: () => Promise<GlobalSettings>
  /** Blocking IPC for startup decisions that cannot wait for hydration; call sparingly. */
  getSync: () => GlobalSettings | null
  set: (args: Partial<GlobalSettings>) => Promise<GlobalSettings>
  setActiveRuntimeEnvironmentPreference: (args: {
    environmentId: string | null
  }) => Promise<GlobalSettings>
  updatePRBotAuthorOverride: (args: { author: string; isBot: boolean }) => Promise<GlobalSettings>
  listFonts: () => Promise<string[]>
  previewGhosttyImport: (
    source?: TerminalConfigImportSource
  ) => Promise<TerminalConfigImportPreview>
  previewKittyImport: (source?: TerminalConfigImportSource) => Promise<TerminalConfigImportPreview>
  previewWarpThemeImport: (source: WarpThemeImportSource) => Promise<WarpThemeImportPreview>
  onChanged: (callback: (updates: Partial<GlobalSettings>) => void) => () => void
}

export type KeybindingsApi = {
  get: () => Promise<KeybindingFileSnapshot>
  ensureFile: () => Promise<KeybindingFileSnapshot>
  setAction: (args: {
    actionId: KeybindingActionId
    bindings: string[] | null
  }) => Promise<KeybindingFileSnapshot>
  reload: () => Promise<KeybindingFileSnapshot>
  openFile: () => Promise<KeybindingFileSnapshot>
  revealFile: () => Promise<KeybindingFileSnapshot>
  onChanged: (callback: (snapshot: KeybindingFileSnapshot) => void) => () => void
}
