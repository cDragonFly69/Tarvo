export type ClaudeGuardSettings = {
  /** Default true: initialize new managed Claude profiles with a clean `.claude.json` without copying host identity/telemetry. */
  claudeCleanProfileIsolation?: boolean
}

export type ClaudeResidueItemKind = 'directory' | 'config-field'

export type ClaudeResidueItemCategory =
  | 'usage-cache-dir'
  | 'feature-cache-dir'
  | 'account-link-field'
  | 'device-id-field'
  | 'anonymous-id-field'
  | 'feature-cache-field'

export type ClaudeResidueItem = {
  id: string
  kind: ClaudeResidueItemKind
  category: ClaudeResidueItemCategory
  /** Plain-language description safe for display; never contains tokens, emails, or raw IDs. */
  description: string
  sizeBytes: number
}

export type ClaudeResidueInspectionResult = {
  itemCount: number
  totalSizeBytes: number
  items: ClaudeResidueItem[]
  scannedAt: number
}

export type ClaudeResidueCleanResult = {
  cleanedCount: number
  cleanedItems: ClaudeResidueItem[]
  backupPath: string | null
  cleanedAt: number
}

export type ClaudeGuardAlertKind = 'direct-bypass' | 'same-ip-multi-account' | 'proxy-stalled'

export type ClaudeGuardAlert = {
  kind: ClaudeGuardAlertKind
  detectedAt: number
  /** Number of direct endpoints or concurrent accounts sharing the same exit IP. */
  count: number
}

export type ClaudeGuardWatchdogSnapshot = {
  running: boolean
  activeClaudeSessionCount: number
  alerts: ClaudeGuardAlert[]
  checkedAt: number | null
}

export type ClaudeGuardApi = {
  inspectResidue: () => Promise<ClaudeResidueInspectionResult>
  cleanResidue: () => Promise<ClaudeResidueCleanResult>
  getWatchdogSnapshot: () => Promise<ClaudeGuardWatchdogSnapshot>
  setWatchdogWindowVisible: (visible: boolean) => void
  onWatchdogUpdate: (cb: (snapshot: ClaudeGuardWatchdogSnapshot) => void) => () => void
}
