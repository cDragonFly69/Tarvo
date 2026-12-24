import type { StructuredAgentSessionHost } from './structured-agent-session-host'

export type ShieldModeReleaseOutcome = 'recycled' | 'deferred' | 'unchanged'

export type ShieldModeReleaseSummary = {
  recycledCount: number
  deferredCount: number
}

type ShieldSwitchHost = Pick<
  StructuredAgentSessionHost,
  'loadedSessionIds' | 'releaseOffShieldMode'
>

/** After Shield switches between host and container (or toggles isolation), stop every idle
 *  session child launched under the previous isolation generation so its next turn starts in the
 *  new environment. Busy sessions are left running and counted as `deferredCount`; their stale
 *  `shieldIsolationGeneration` guarantees automatic retirement before their next turn. */
export async function releaseIdleChatsOnShieldModeChange(
  host: ShieldSwitchHost | null,
  committed: () => boolean
): Promise<ShieldModeReleaseSummary> {
  if (!host) {
    return { recycledCount: 0, deferredCount: 0 }
  }
  const outcomes = await Promise.all(
    host.loadedSessionIds().map(async (id): Promise<ShieldModeReleaseOutcome> => {
      try {
        return await host.releaseOffShieldMode(id, committed)
      } catch (error: unknown) {
        console.warn(
          '[structured-agent-session] an idle chat kept the previous shield mode:',
          error
        )
        return 'deferred'
      }
    })
  )
  let recycledCount = 0
  let deferredCount = 0
  for (const outcome of outcomes) {
    if (outcome === 'recycled') {
      recycledCount += 1
    } else if (outcome === 'deferred') {
      deferredCount += 1
    }
  }
  return { recycledCount, deferredCount }
}
