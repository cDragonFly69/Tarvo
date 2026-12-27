import { registerClaudeGuardHandlers, type ClaudeGuardHandlerDeps } from '../claude-guard'
import { registerNetworkMonitorHandlers } from '../network-monitor'

export function registerMonitorHandlers(claudeGuardDeps?: ClaudeGuardHandlerDeps): void {
  registerNetworkMonitorHandlers()
  registerClaudeGuardHandlers(claudeGuardDeps)
}
