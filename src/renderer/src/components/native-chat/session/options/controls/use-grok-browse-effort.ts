import { useState } from 'react'
import { resolveGrokLaunchEffort } from './grok-switcher-catalog'

export function useGrokBrowseEffort(args: {
  currentClientApp: string | undefined
  effortValue: string | undefined
}): {
  pendingEffort: string
  chosenPendingEffort: string | undefined
  launchEffort: (modelId: string) => string
  choosePendingEffort: (value: string) => void
} {
  const [pendingEffort, setPendingEffort] = useState('medium')
  const [pendingEffortChosen, setPendingEffortChosen] = useState(false)
  const chosenPendingEffort = pendingEffortChosen ? pendingEffort : undefined
  const launchEffort = (modelId: string) =>
    resolveGrokLaunchEffort({
      modelId,
      sessionEffort: args.effortValue,
      pendingEffort: chosenPendingEffort,
      fromOtherClient: args.currentClientApp !== 'grok'
    })
  return {
    pendingEffort,
    chosenPendingEffort,
    launchEffort,
    choosePendingEffort: (value) => {
      setPendingEffortChosen(true)
      setPendingEffort(value)
    }
  }
}
