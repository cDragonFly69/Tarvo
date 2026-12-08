import type { ClaudeUsagePersistedFile } from './types'
import type { ClaudeUsageScanFile } from './transcript-record-parser'
import {
  createClaudeUsageLocationResolver,
  localDayFromTimestamp,
  type ClaudeUsageWorktreeRef
} from './worktree-attribution'
import { buildClaudeUsageProjectionIntegrity } from './transcript-projection-integrity'
import { longContextThresholdTokens } from './claude-model-pricing'
import { retainUsageEvent } from '../usage/reporting/range-query/usage-event-window'
import type { RustClaudeProjectionContext } from './rust-claude-projection'
import type { RustClaudeProjection } from './rust-claude-projection-output'

/** v3 remains compatible: the projection engine changed, the persisted semantics did not. */
export const CLAUDE_USAGE_PROJECTION_VERSION = 3

function retainedSeed(
  previous: ClaudeUsagePersistedFile | undefined,
  now: number
): RustClaudeProjection | null {
  if (!previous) {
    return null
  }
  const state = previous.parseResumeState
  if (!state) {
    throw new Error('Claude resumed projection requires a checkpoint.')
  }
  return {
    sessions: previous.sessions.map((session) =>
      session.usageEvents
        ? {
            ...session,
            usageEvents: session.usageEvents.filter((event) =>
              retainUsageEvent(event.timestamp, now)
            )
          }
        : session
    ),
    dailyAggregates: previous.dailyAggregates,
    ownedDedupeKeys: previous.ownedDedupeKeys,
    hasDeferredClaims: previous.hasDeferredClaims,
    ownedTokenMaxima: state.ownedTokenMaxima,
    projections: state.projections,
    encounterOrder: state.encounterOrder
  }
}

export async function projectClaudeUsageScanFile(
  read: ClaudeUsageScanFile,
  worktreeLookup: Map<string, ClaudeUsageWorktreeRef>,
  claimKey: (key: string) => boolean,
  previous?: ClaudeUsagePersistedFile
): Promise<ClaudeUsagePersistedFile> {
  try {
    const now = Date.now()
    const retained = retainedSeed(read.resumed ? previous : undefined, now)
    const resolveLocation = createClaudeUsageLocationResolver(worktreeLookup)
    const locations: RustClaudeProjectionContext['locations'] = []
    for (const cwd of read.input.cwds) {
      const location = await resolveLocation(cwd)
      locations.push([
        cwd,
        location.projectKey,
        location.projectLabel,
        location.repoId,
        location.worktreeId
      ])
    }
    const models = new Set([
      ...read.input.models,
      ...(retained?.projections.map((route) => route.model) ?? [])
    ])
    const result = await read.projection.project({
      previous: retained,
      claimed: read.input.keys.map(claimKey),
      timestamps: read.input.timestamps.map((timestamp) => [
        timestamp,
        localDayFromTimestamp(timestamp),
        retainUsageEvent(timestamp, now)
      ]),
      locations,
      thresholds: [...models].map((model) => [model, longContextThresholdTokens(model)])
    })
    const projected: ClaudeUsagePersistedFile = {
      ...read.processedFile,
      sessions: result.sessions,
      dailyAggregates: result.dailyAggregates,
      ownedDedupeKeys: result.ownedDedupeKeys,
      hasDeferredClaims: result.hasDeferredClaims,
      projectionVersion: CLAUDE_USAGE_PROJECTION_VERSION,
      parseResumeState: read.checkpoint
        ? {
            ...read.checkpoint,
            lineCount: read.committedLineCount,
            ownedTokenMaxima: result.ownedTokenMaxima,
            projections: result.projections,
            encounterOrder: result.encounterOrder
          }
        : null
    }
    if (projected.parseResumeState) {
      projected.parseResumeState.projectionIntegrity =
        buildClaudeUsageProjectionIntegrity(projected)
    }
    return projected
  } finally {
    await read.projection.abort()
  }
}
