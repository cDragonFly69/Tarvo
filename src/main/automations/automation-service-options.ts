import type { Automation } from '../../shared/automations/automation-definition'
import type { AutomationDispatchResult } from '../../shared/automations/history/automation-run'
import type { AutomationUsageClient } from '../../shared/backend/backend-service-contract'
import type { PublishAutomationsChanged } from '../../shared/remote-runtime/session-graph/runtime-client-events'
import type { Store } from '../persistence/loading-store/store'
import type * as Launch from './launch/automation-launch'
import {
  AutomationRunCompletionWatcher,
  type AutomationRunTerminalObserver
} from './observation/run-completion-watcher'
import type { RunTerminalRetention } from './terminal-retention/run-terminal-retention'

export type AutomationServiceOptions<Service> = {
  tickMs?: number
  claudeUsage?: AutomationUsageClient
  codexUsage?: AutomationUsageClient
  allowRemoteHostScheduling?: boolean
  terminalLauncher?: Launch.AutomationTerminalLauncher
  botDispatcher?: Launch.AutomationBotLauncher
  onRunRefused?: (automation: Automation, error: string) => void
  chatDispatcher?: Launch.AutomationLauncher
  terminalObserver?: AutomationRunTerminalObserver
  isHostQuitting?: () => boolean
  onAutomationsChanged?: PublishAutomationsChanged
  runTerminalRetention?: (service: Service) => RunTerminalRetention
}

export function createAutomationCompletionWatcher<Service>(
  store: Store,
  opts: AutomationServiceOptions<Service>,
  markDispatchResult: (result: AutomationDispatchResult) => Promise<unknown>
): AutomationRunCompletionWatcher | null {
  if (!opts.terminalObserver) {
    return null
  }
  return new AutomationRunCompletionWatcher({
    observer: opts.terminalObserver,
    readRun: (automationId, runId) =>
      store.listAutomationRuns(automationId).find((entry) => entry.id === runId) ?? null,
    markDispatchResult,
    isHostQuitting: opts.isHostQuitting
  })
}
