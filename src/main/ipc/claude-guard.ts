import { app, ipcMain, type WebContents } from 'electron'
import type { AgentStatusIpcPayload } from '../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { AgentStatusState } from '../../shared/agent-status/contracts/agent-status-types'
import { resolveClaudePaneFolder } from '../../shared/agent-accounts/claude/claude-pane-account-folder'
import type { ClaudeManagedAccount } from '../../shared/agent-accounts/managed-account-types'
import type { ClaudeGuardWatchdogSnapshot } from '../../shared/security/claude-guard-types'
import {
  cleanClaudeResidue,
  inspectClaudeResidue
} from '../security/claude-guard/claude-residue-cleaner'
import {
  ClaudeRuntimeWatchdog,
  type ActiveClaudeSessionInfo
} from '../security/claude-guard/claude-runtime-watchdog'
import { setManagedClaudeTrafficListener } from '../security/network-monitor/network-monitor-tap'
import { getNetworkMonitorService } from './network-monitor'

export type ClaudeGuardManagedAccount = ClaudeManagedAccount & {
  runsOnSystemDefault?: boolean
}

export type ClaudeGuardHandlerDeps = {
  getSettings: () => {
    claudeManagedAccounts?: ClaudeGuardManagedAccount[]
    activeClaudeManagedAccountId?: string | null
  }
  getAgentStatusSnapshot?: () => AgentStatusIpcPayload[]
  subscribeAgentStatusRowChanges?: (listener: (paneKey: string) => void) => () => void
  getDefaultExitIp?: () => string | null
}

const ACTIVE_CLAUDE_STATES: ReadonlySet<AgentStatusState> = new Set([
  'working',
  'blocked',
  'waiting'
])

const liveContents = new Set<WebContents>()
const watchedContents = new WeakSet<WebContents>()
let watchdogInstance: ClaudeRuntimeWatchdog | null = null
let activeDeps: ClaudeGuardHandlerDeps | null = null
let unsubscribeStatusChanges: (() => void) | null = null
let registered = false

function broadcastWatchdog(snapshot: ClaudeGuardWatchdogSnapshot): void {
  let removed = false
  for (const contents of liveContents) {
    if (contents.isDestroyed()) {
      liveContents.delete(contents)
      removed = true
      continue
    }
    contents.send('claudeGuard:watchdogUpdate', snapshot)
  }
  if (removed && liveContents.size === 0) {
    watchdogInstance?.setWindowVisible(false)
  }
}

export function collectActiveClaudeSessions(
  deps: ClaudeGuardHandlerDeps | null
): ActiveClaudeSessionInfo[] {
  if (!deps?.getAgentStatusSnapshot) {
    return []
  }
  const rows = deps.getAgentStatusSnapshot()
  const settings = deps.getSettings()
  const managedAccounts = settings.claudeManagedAccounts ?? []
  const defaultExitIp =
    deps.getDefaultExitIp?.() ?? getNetworkMonitorService().getSnapshot().egress?.ip ?? null

  const active: ActiveClaudeSessionInfo[] = []
  for (const row of rows) {
    if (row.agentType !== 'claude') {
      continue
    }
    if (row.paneSleep || !ACTIVE_CLAUDE_STATES.has(row.state)) {
      continue
    }
    const folder = resolveClaudePaneFolder(
      row.providerSession?.transcriptPath,
      managedAccounts,
      undefined,
      process.platform
    )
    let accountId: string
    if (folder?.kind === 'account') {
      accountId = folder.accountId
    } else if (folder?.kind === 'system-default') {
      const activeAccount = managedAccounts.find(
        (candidate) => candidate.id === settings.activeClaudeManagedAccountId
      )
      const systemDefaultMapped = activeAccount?.runsOnSystemDefault
        ? activeAccount
        : managedAccounts.find((candidate) => candidate.runsOnSystemDefault)
      accountId = systemDefaultMapped ? systemDefaultMapped.id : 'system-default'
    } else {
      accountId = settings.activeClaudeManagedAccountId ?? 'system-default'
    }
    const matchedAccount = managedAccounts.find((candidate) => candidate.id === accountId)
    const authKind: ActiveClaudeSessionInfo['authKind'] =
      matchedAccount?.authMethod === 'subscription-oauth'
        ? 'subscription'
        : matchedAccount
          ? 'unknown'
          : 'subscription'
    const exitIp = matchedAccount?.shieldBinding?.lastExit?.ip ?? defaultExitIp
    active.push({
      sessionId: row.paneKey,
      accountId,
      authKind,
      exitIp
    })
  }
  return active
}

function ensureWatchdog(): ClaudeRuntimeWatchdog {
  if (!watchdogInstance) {
    watchdogInstance = new ClaudeRuntimeWatchdog({
      getActiveClaudeSessions: () => collectActiveClaudeSessions(activeDeps),
      onUpdate: (snapshot) => broadcastWatchdog(snapshot)
    })
  }
  return watchdogInstance
}

export function notifyClaudeGuardActivity(): void {
  watchdogInstance?.syncActivity()
}

export function registerClaudeGuardHandlers(deps?: ClaudeGuardHandlerDeps): void {
  if (deps) {
    activeDeps = deps
    unsubscribeStatusChanges?.()
    unsubscribeStatusChanges =
      deps.subscribeAgentStatusRowChanges?.(() => notifyClaudeGuardActivity()) ?? null
  }
  setManagedClaudeTrafficListener(() => notifyClaudeGuardActivity())
  if (registered) {
    return
  }
  registered = true

  ipcMain.handle('claudeGuard:inspectResidue', () => inspectClaudeResidue())
  ipcMain.handle('claudeGuard:cleanResidue', () => cleanClaudeResidue())
  ipcMain.handle('claudeGuard:getWatchdogSnapshot', () => {
    const watchdog = ensureWatchdog()
    watchdog.syncActivity()
    return watchdog.getSnapshot()
  })
  ipcMain.on('claudeGuard:setWindowVisible', (event, visible: boolean) => {
    const sender = event.sender
    liveContents.delete(sender)
    const watchdog = ensureWatchdog()
    if (visible) {
      if (sender.isDestroyed()) {
        if (liveContents.size === 0) {
          watchdog.setWindowVisible(false)
        }
        return
      }
      liveContents.add(sender)
      if (!watchedContents.has(sender)) {
        watchedContents.add(sender)
        sender.once('destroyed', () => {
          liveContents.delete(sender)
          if (liveContents.size === 0) {
            watchdog.setWindowVisible(false)
          }
        })
      }
      watchdog.setWindowVisible(true)
      if (!sender.isDestroyed()) {
        sender.send('claudeGuard:watchdogUpdate', watchdog.getSnapshot())
      }
      return
    }
    if (liveContents.size === 0) {
      watchdog.setWindowVisible(false)
    }
  })

  if (typeof app?.once === 'function') {
    app.once('before-quit', () => {
      unsubscribeStatusChanges?.()
      unsubscribeStatusChanges = null
      setManagedClaudeTrafficListener(null)
      watchdogInstance?.dispose()
    })
  }
}

export function resetClaudeGuardForTests(): void {
  liveContents.clear()
  unsubscribeStatusChanges?.()
  unsubscribeStatusChanges = null
  setManagedClaudeTrafficListener(null)
  watchdogInstance?.dispose()
  watchdogInstance = null
  activeDeps = null
  registered = false
}
