import { ipcRenderer } from 'electron'
import type {
  TerminalConfigImportPreview,
  TerminalConfigImportSource
} from '../../../shared/terminal/appearance/terminal-config-import-preview'
import type {
  WarpThemeImportPreview,
  WarpThemeImportSource
} from '../../../shared/terminal-themes/terminal-custom-themes'
import type { PreloadApi } from '../../api-types'
import type {
  ClaudeProxyGuardState,
  ClaudeSameIpSwitchAlert,
  ManagedNetworkState,
  NetworkScope
} from '../../../shared/network/managed-network'

export const settingsApi = {
  managedNetwork: {
    get: () => ipcRenderer.invoke('settings:managed-network:get'),
    save: (state: ManagedNetworkState) =>
      ipcRenderer.invoke('settings:managed-network:save', state),
    requireClaudeStrictProxy: (required: boolean) =>
      ipcRenderer.invoke('settings:managed-network:require-claude-strict-proxy', required),
    healthCheck: (revision?: number, secret?: string) =>
      ipcRenderer.invoke('settings:managed-network:health-check', revision, secret),
    restoreClaudeNode: (revision: number, secret?: string) =>
      ipcRenderer.invoke('settings:managed-network:restore-claude-node', revision, secret),
    getClaudeProxyGuardState: () =>
      ipcRenderer.invoke('settings:managed-network:claude-proxy-guard'),
    recheckClaudeProxyGuard: () =>
      ipcRenderer.invoke('settings:managed-network:claude-proxy-guard-recheck'),
    trustClaudeProxyEgress: () =>
      ipcRenderer.invoke('settings:managed-network:claude-proxy-guard-trust-egress'),
    switchClaudeProxyToSystem: (suggestedUrl?: string) =>
      ipcRenderer.invoke(
        'settings:managed-network:claude-proxy-guard-switch-system-proxy',
        suggestedUrl
      ),
    clearClaudeProxyBlockedLog: () =>
      ipcRenderer.invoke('settings:managed-network:claude-proxy-guard-clear-log'),
    onClaudeProxyGuardChange: (callback: (state: ClaudeProxyGuardState) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, state: ClaudeProxyGuardState): void =>
        callback(state)
      ipcRenderer.on('settings:managed-network:claude-proxy-guard-changed', listener)
      return () =>
        ipcRenderer.removeListener('settings:managed-network:claude-proxy-guard-changed', listener)
    },
    getClaudeSameIpSwitchAlert: () =>
      ipcRenderer.invoke('settings:managed-network:claude-same-ip-switch-get'),
    dismissClaudeSameIpSwitchAlert: () =>
      ipcRenderer.invoke('settings:managed-network:claude-same-ip-switch-dismiss'),
    onClaudeSameIpSwitch: (
      callback: (alert: ClaudeSameIpSwitchAlert | null) => void
    ): (() => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        alert: ClaudeSameIpSwitchAlert | null
      ): void => callback(alert)
      ipcRenderer.on('settings:managed-network:claude-same-ip-switch', listener)
      return () =>
        ipcRenderer.removeListener('settings:managed-network:claude-same-ip-switch', listener)
    },
    probeProxy: (input?: { candidateUrl?: string }) =>
      ipcRenderer.invoke('settings:managed-network:probe-proxy', input),
    connections: (scope: NetworkScope) =>
      ipcRenderer.invoke('settings:managed-network:connections', scope)
  },
  get: () => ipcRenderer.invoke('settings:get'),

  getSync: () => ipcRenderer.sendSync('settings:get-sync'),

  set: (args: Record<string, unknown>) => ipcRenderer.invoke('settings:set', args),

  setActiveRuntimeEnvironmentPreference: (args: { environmentId: string | null }) =>
    ipcRenderer.invoke('settings:set-active-runtime-environment-preference', args),

  updatePRBotAuthorOverride: (args: { author: string; isBot: boolean }) =>
    ipcRenderer.invoke('settings:update-pr-bot-author-override', args),

  listFonts: (): Promise<string[]> => ipcRenderer.invoke('settings:listFonts'),

  previewGhosttyImport: (
    source?: TerminalConfigImportSource
  ): Promise<TerminalConfigImportPreview> =>
    ipcRenderer.invoke('settings:previewGhosttyImport', source),

  previewKittyImport: (source?: TerminalConfigImportSource): Promise<TerminalConfigImportPreview> =>
    ipcRenderer.invoke('settings:previewKittyImport', source),

  previewWarpThemeImport: (source: WarpThemeImportSource): Promise<WarpThemeImportPreview> =>
    ipcRenderer.invoke('settings:previewWarpThemeImport', source),

  onChanged: (callback: (updates: Record<string, unknown>) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, updates: Record<string, unknown>): void =>
      callback(updates)
    ipcRenderer.on('settings:changed', listener)
    return () => ipcRenderer.removeListener('settings:changed', listener)
  }
} satisfies PreloadApi['settings']
