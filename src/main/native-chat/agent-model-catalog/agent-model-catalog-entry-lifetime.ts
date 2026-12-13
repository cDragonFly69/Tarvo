import {
  independentAgentModelCatalog,
  keepsRicherAgentModelListing,
  usesModelSpecificAcpEfforts
} from '../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import {
  AGENT_MODEL_CATALOG_RELIST_MS,
  seenAgentModelRows,
  seenRowsTiebreak,
  withSeenRows
} from './agent-model-catalog-seen-rows'
import {
  AGENT_MODEL_CATALOG_FAILURE_TTL_MS,
  type AgentModelCatalogFailures
} from './agent-model-catalog-failures'
import type { AgentModelCatalogPersistence } from './agent-model-catalog-persistence'
import type { createAgentModelEffortDiscovery } from './agent-model-catalog-effort-discovery'
import {
  agentModelCatalogEntryWithSuccess,
  agentModelCatalogListingKey,
  type AgentModelCatalogEntry,
  type AgentModelCatalogSuccess,
  type AgentModelCatalogSource
} from './agent-model-catalog-entry'

const CODEX_RECHECK_MS = 15 * 60_000

// A discovery deadline schedules a new read without revoking the last complete listing.
export function catalogReadDue(
  entry: AgentModelCatalogEntry | undefined,
  partial: { agent: string; at: number } | undefined,
  due: boolean,
  now: number
): boolean {
  if (partial) {
    return (
      partial.agent === 'codex' &&
      (now < partial.at || now - partial.at >= AGENT_MODEL_CATALOG_FAILURE_TTL_MS)
    )
  }
  if (entry?.agent === 'codex' && entry.discovered) {
    const age = now - entry.discovered.at
    if (age < 0 || age >= CODEX_RECHECK_MS) {
      return true
    }
  }
  return !entry || agentModelCatalogEntryIsStale(entry, due, now)
}

export function agentModelCatalogEntryIsStale(
  entry: AgentModelCatalogEntry,
  due: boolean,
  now: number
): boolean {
  return (
    due ||
    !entry.discovered ||
    (keepsRicherAgentModelListing(entry.agent) &&
      (entry.seen?.relistAfter === undefined || now >= entry.seen.relistAfter))
  )
}

export function recordAgentModelCatalogPartialAttempt(
  attempts: Map<string, { agent: string; at: number }>,
  key: string,
  agent: string,
  now: number,
  cap: number
): void {
  attempts.set(key, { agent, at: now })
  while (attempts.size > cap) {
    const oldest = attempts.keys().next().value
    if (oldest !== undefined) {
      attempts.delete(oldest)
    }
  }
}

export function agentModelEffortProbeDue(
  entry: AgentModelCatalogEntry | undefined,
  attempts: Map<string, { agent: string; at: number }>,
  model: string | undefined
): boolean {
  if (!model || !entry || !usesModelSpecificAcpEfforts(entry.agent)) {
    return false
  }
  return (
    entry.models.some((row) => row.id === model && row.effortsKnown === false) &&
    !attempts.has(JSON.stringify([entry.fingerprint, model]))
  )
}

export function evictAgentModelCatalogEntries(
  entries: Map<string, AgentModelCatalogEntry>,
  dueEntries: Set<string>,
  partialAttempts: Map<string, { agent: string; at: number }>,
  cap: number,
  retiredObservations: Set<string>
): void {
  for (const key of entries.keys()) {
    if (entries.size <= cap) {
      return
    }
    entries.delete(key)
    dueEntries.delete(key)
    partialAttempts.delete(key)
    retiredObservations.delete(key)
  }
}

export function retireAgentModelCatalogObservations(
  entries: ReadonlyMap<string, AgentModelCatalogEntry>,
  dueEntries: Set<string>,
  retiredObservations: Set<string>,
  partialAttempts: Map<string, { agent: string; at: number }>,
  agent: string
): void {
  for (const entry of entries.values()) {
    if (entry.agent === agent) {
      dueEntries.add(entry.fingerprint)
      retiredObservations.add(entry.fingerprint)
    }
  }
  for (const [key, attempt] of partialAttempts) {
    if (attempt.agent === agent) {
      partialAttempts.delete(key)
    }
  }
}

export function agentModelCatalogLaunchAgents(
  revisions: ReadonlyMap<string, number>,
  entries: ReadonlyMap<string, AgentModelCatalogEntry>
): Set<string> {
  return new Set([...revisions.keys(), ...[...entries.values()].map((entry) => entry.agent)])
}

export function createAgentModelCatalogEntryFactory(
  entries: ReadonlyMap<string, AgentModelCatalogEntry>,
  retiredObservations: ReadonlySet<string>,
  now: () => number,
  inputStamp: (fingerprint: string) => string | undefined
) {
  return (
    fingerprint: string,
    agent: string,
    success: AgentModelCatalogSuccess,
    source: AgentModelCatalogSource
  ) => {
    const previous = retiredObservations.has(fingerprint) ? undefined : entries.get(fingerprint)
    // A later write is newer even within one millisecond, so an equally long probe replaces a chat's.
    const clock = now()
    const at = Math.max(clock, seenRowsTiebreak(agent, previous))
    return withSeenRows(
      agentModelCatalogEntryWithSuccess(previous, { agent, fingerprint }, success, source, at),
      seenAgentModelRows(agent, previous?.seen, success.models, source, inputStamp(fingerprint))
    )
  }
}

function writeAgentModelCatalogSuccess(
  state: {
    entries: Map<string, AgentModelCatalogEntry>
    retiredObservations: Set<string>
    dueEntries: Set<string>
    failures: AgentModelCatalogFailures
    efforts: ReturnType<typeof createAgentModelEffortDiscovery>
    entryFromSuccess: ReturnType<typeof createAgentModelCatalogEntryFactory>
    now: () => number
    persistence: AgentModelCatalogPersistence | null
    evict: () => void
  },
  fingerprint: string,
  agent: string,
  success: AgentModelCatalogSuccess,
  source: AgentModelCatalogSource,
  settled = true,
  accountKnown = settled,
  unchanged = false
): AgentModelCatalogEntry | null {
  let entry =
    (unchanged ? state.entries.get(fingerprint) : undefined) ??
    state.entryFromSuccess(fingerprint, agent, success, source)
  if (!entry) {
    if (settled && source === 'discovery' && independentAgentModelCatalog(agent)) {
      state.failures.probeFailed(fingerprint, agent, new Error('agent listed no models'))
    }
    return null
  }
  state.retiredObservations.delete(fingerprint)
  const previous = state.entries.get(fingerprint)
  if (entry.seen && source === 'discovery') {
    const checked = settled && accountKnown && !success.unavailable
    entry = {
      ...entry,
      seen: {
        ...entry.seen,
        relistAfter: checked
          ? state.now() + AGENT_MODEL_CATALOG_RELIST_MS
          : previous?.seen?.relistAfter
      }
    }
  }
  const changed =
    !previous || agentModelCatalogListingKey(previous) !== agentModelCatalogListingKey(entry)
  if (keepsRicherAgentModelListing(agent)) {
    if (previous && !changed) {
      // Check metadata renews separately; unchanged directory facts keep their durable clocks.
      entry = {
        ...entry,
        discovered: previous.discovered,
        live: previous.live,
        configured: previous.configured
      }
    }
    if (settled && accountKnown && source === 'discovery' && entry.unverified) {
      const { unverified: _unverified, ...confirmed } = entry
      entry = confirmed
    } else if (previous?.unverified && !(settled && accountKnown && source === 'discovery')) {
      entry = { ...entry, unverified: true }
    }
  }
  state.entries.delete(fingerprint)
  state.entries.set(fingerprint, entry)
  // Live listings cannot clear discovery failures or account-unavailability verdicts.
  if (source === 'discovery') {
    if (settled) {
      state.dueEntries.delete(fingerprint)
    }
    if (accountKnown || success.unavailable) {
      state.failures.listed(fingerprint, agent, success.origin, success.unavailable)
    }
  }
  if (settled && source === 'discovery' && independentAgentModelCatalog(agent)) {
    state.efforts.catalogAttempted(fingerprint, agent, success.complete === true)
  }
  state.evict()
  // Unchanged per-turn listings need no disk write.
  if (previous !== entry && (changed || previous?.seen?.relistAfter !== entry.seen?.relistAfter)) {
    state.persistence?.save(() => [...state.entries.values()])
  }
  return entry
}

export function createAgentModelCatalogSuccessWriter(
  readState: () => Parameters<typeof writeAgentModelCatalogSuccess>[0]
) {
  return (
    fingerprint: string,
    agent: string,
    success: AgentModelCatalogSuccess,
    source: AgentModelCatalogSource,
    settled = true,
    accountKnown = settled,
    unchanged = false
  ) =>
    writeAgentModelCatalogSuccess(
      readState(),
      fingerprint,
      agent,
      success,
      source,
      settled,
      accountKnown,
      unchanged
    )
}
