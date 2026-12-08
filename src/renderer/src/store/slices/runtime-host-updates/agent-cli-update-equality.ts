import type {
  AgentCliInventoryEntry,
  AgentCliUpdate
} from '../../../../../shared/agent-launch/installation/agent-cli-update'

export function sameAgentCliUpdates(
  a: readonly AgentCliUpdate[],
  b: readonly AgentCliUpdate[]
): boolean {
  return (
    a.length === b.length &&
    a.every((update, index) => {
      const other = b[index]
      return (
        other?.agent === update.agent &&
        other.installedVersion === update.installedVersion &&
        other.latestVersion === update.latestVersion &&
        other.command === update.command &&
        other.runnable === update.runnable &&
        JSON.stringify(other.models ?? []) === JSON.stringify(update.models ?? [])
      )
    })
  )
}

export function sameAgentCliInstalled(
  a: readonly AgentCliInventoryEntry[],
  b: readonly AgentCliInventoryEntry[]
): boolean {
  return (
    a.length === b.length &&
    a.every((entry, index) => {
      const other = b[index]
      return (
        other?.agent === entry.agent &&
        other.installedVersion === entry.installedVersion &&
        other.latestVersion === entry.latestVersion &&
        other.updateAvailable === entry.updateAvailable &&
        other.installSource === entry.installSource &&
        other.program === entry.program
      )
    })
  )
}
