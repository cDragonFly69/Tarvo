import { PROVIDER_ORDER, PROVIDER_PRESENTATION } from './usage-providers'
import type { UsageProviderKind } from './usage-view-types'

function usageEnvironmentIssues(
  unavailableProviders: readonly UsageProviderKind[],
  gt: (source: string, values?: Readonly<Record<string, string | number>>) => string
): string[] {
  return [
    gt('Historical usage is not available for {providers} on this host.', {
      providers: unavailableProviders
        .map((provider) => PROVIDER_PRESENTATION[provider].label)
        .join(', ')
    }),
    gt('Speed details are not available in these usage records.')
  ]
}

export function usageModalIssues(
  overviewProviders: readonly { id: UsageProviderKind }[],
  showIssues: boolean,
  gt: (source: string, values?: Readonly<Record<string, string | number>>) => string
): string[] {
  if (!showIssues) {
    return []
  }
  const unavailable = PROVIDER_ORDER.filter(
    (provider) => !overviewProviders.some((entry) => entry.id === provider)
  )
  return usageEnvironmentIssues(unavailable, gt)
}
