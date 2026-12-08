import { basename } from 'node:path'
import {
  readJsonlFileSnapshot,
  type JsonlFileSnapshot
} from '../usage/source-input/jsonl/jsonl-file-snapshot'
import { readJsonlRawBatchesFromOffset } from '../usage/source-input/jsonl/jsonl-line-offsets'
import {
  openJsonlFileReader,
  validateJsonlFileReader,
  jsonlPhysicalFileId
} from '../usage/source-input/jsonl/jsonl-file-checkpoint'
import { attributeCodexUsageEvent } from './codex-usage-event-attribution'
import type { UsageWorktreeResolver } from '../usage/worktree-attribution/usage-worktree-resolver'
import type { UsageEventAttribution } from '../usage/worktree-attribution/usage-event-attribution'
import { parseRustCodexBatch } from './rust-codex-records'
import {
  batchRawUsageLines,
  MAX_RAW_USAGE_LINE_BYTES
} from '../usage/source-input/jsonl/rust-usage-record-batches'
import { codexUsageAggregation, type CodexUsageMetric } from './codex-usage-aggregation'
import { createRustUsageAccumulator } from '../usage/rollups/rust-usage-aggregation'
import {
  buildCodexRolloutResumeState,
  resolveCodexRolloutResume
} from './codex-rollout-resume-state'
import type {
  CodexUsageAttributedEvent,
  CodexUsageParseContext,
  CodexUsageDailyAggregate,
  CodexUsageParseResumeState,
  CodexUsagePersistedFile,
  CodexUsageProcessedFile,
  CodexUsageSession
} from './types'

const { finalizeSessions, mergeSessions, mergeDailyAggregates, sortDailyAggregates } =
  codexUsageAggregation

export type CodexRolloutParseOptions = {
  /** Suffix-only parse for a diverged legacy copied-session bridge. */
  legacySourceSkipBytes?: number
  canClaimEventKey?: (eventKey: string) => boolean
  commitEventKey?: (eventKey: string) => void
  /** Resume point verified by the caller, with the cached projection to extend. */
  resume?: { state: CodexUsageParseResumeState; previous: CodexUsagePersistedFile }
}

export async function getProcessedFileInfo(filePath: string): Promise<CodexUsageProcessedFile> {
  const fileStat = await readJsonlFileSnapshot(filePath)
  return processedFileInfo(filePath, fileStat)
}

function processedFileInfo(filePath: string, fileStat: JsonlFileSnapshot): CodexUsageProcessedFile {
  return {
    path: filePath,
    mtimeMs: fileStat.mtimeMs,
    size: fileStat.size,
    ctimeMs: fileStat.ctimeMs,
    physicalFileId: jsonlPhysicalFileId(fileStat)
  }
}

function mergeRolloutProjections(
  previous: CodexUsagePersistedFile,
  appended: { sessions: CodexUsageSession[]; dailyAggregates: CodexUsageDailyAggregate[] }
): { sessions: CodexUsageSession[]; dailyAggregates: CodexUsageDailyAggregate[] } {
  const sessionsById = new Map<string, CodexUsageSession>()
  mergeSessions(sessionsById, previous.sessions)
  mergeSessions(sessionsById, appended.sessions)
  const dailyByKey = new Map<string, CodexUsageDailyAggregate>()
  mergeDailyAggregates(dailyByKey, previous.dailyAggregates)
  mergeDailyAggregates(dailyByKey, appended.dailyAggregates)
  return {
    sessions: finalizeSessions(sessionsById),
    dailyAggregates: sortDailyAggregates(dailyByKey)
  }
}

function createParseContext(
  filePath: string,
  options: CodexRolloutParseOptions
): CodexUsageParseContext {
  const resume = options.resume?.state
  if (resume) {
    return {
      sessionId: resume.sessionId,
      sessionCwd: resume.sessionCwd,
      currentCwd: resume.currentCwd,
      currentModel: resume.currentModel,
      currentTurnId: resume.currentTurnId,
      previousTotals: resume.previousTotals,
      totalOnlyBaselinePending: false
    }
  }
  return {
    sessionId: basename(filePath, '.jsonl'),
    sessionCwd: null,
    currentCwd: null,
    currentModel: null,
    previousTotals: null,
    // A copied suffix lacks prefix context; its first total-only snapshot establishes the baseline.
    totalOnlyBaselinePending: (options.legacySourceSkipBytes ?? 0) > 0
  }
}

export async function parseCodexUsageFile(
  filePath: string,
  resolveWorktree: UsageWorktreeResolver,
  options: CodexRolloutParseOptions = {}
): Promise<CodexUsagePersistedFile> {
  let parseOptions = options
  for (;;) {
    const reader = await openJsonlFileReader(filePath)
    let accumulator: ReturnType<
      typeof createRustUsageAccumulator<
        Omit<CodexUsageAttributedEvent, 'eventKey' | 'cwd'>,
        CodexUsageMetric
      >
    > | null = null
    try {
      // Verification, parsing and checkpointing must all read the same opened file.
      if (
        parseOptions.resume &&
        (await resolveCodexRolloutResume(filePath, parseOptions.resume.previous, reader)) === null
      ) {
        parseOptions = { ...parseOptions, resume: undefined }
        continue
      }

      const legacySourceSkipBytes = parseOptions.legacySourceSkipBytes ?? 0
      const startOffset = parseOptions.resume?.state.parsedBytes ?? legacySourceSkipBytes
      let context = createParseContext(filePath, parseOptions)
      accumulator = createRustUsageAccumulator<
        Omit<CodexUsageAttributedEvent, 'eventKey' | 'cwd'>,
        CodexUsageMetric
      >('codex', 'retained', { rawRecords: true })
      const ownedEventKeys = new Set<string>()
      let hasDeferredClaims = false
      let parsedBytes = startOffset
      let resumeContext = context
      let partialTailProducedEvent = false

      const lines = readJsonlRawBatchesFromOffset(
        filePath,
        startOffset,
        reader,
        MAX_RAW_USAGE_LINE_BYTES
      )
      for await (const rows of batchRawUsageLines(lines)) {
        const batch = await parseRustCodexBatch(accumulator, rows, context)
        context = batch.context
        resumeContext = batch.tailContext ?? context
        for (const row of rows) {
          if (row.terminated) {
            parsedBytes = row.endOffset
          }
        }
        const attributions: (UsageEventAttribution & { index: number })[] = []
        for (const parsed of batch.events) {
          if (!rows[parsed.index].terminated) {
            partialTailProducedEvent = true
          }
          // Deferred records still advance cumulative totals without retaining their copies.
          if (parseOptions.canClaimEventKey && !parseOptions.canClaimEventKey(parsed.eventKey)) {
            hasDeferredClaims = true
            continue
          }
          ownedEventKeys.add(parsed.eventKey)
          const attributed = attributeCodexUsageEvent(parsed, resolveWorktree)
          if (attributed) {
            attributions.push(attributed)
          }
        }
        await accumulator.attributeRawRecords(attributions)
      }

      // A counted unterminated row would be counted again from the committed offset.
      const resumeStateSuppressed = partialTailProducedEvent || legacySourceSkipBytes > 0
      const parseResumeState = resumeStateSuppressed
        ? null
        : await buildCodexRolloutResumeState(
            filePath,
            parsedBytes,
            resumeContext,
            parseOptions.resume?.state.headDigest ?? null,
            reader
          )

      if (
        !(await validateJsonlFileReader(reader, parseOptions.resume?.state)) ||
        (parseOptions.resume && !resumeStateSuppressed && parseResumeState === null)
      ) {
        await accumulator.abort()
        parseOptions = { ...parseOptions, resume: undefined }
        continue
      }

      await reader.handle.close()

      const appended = await accumulator.finalize()
      // Failed reads or aggregations cannot claim keys that would hide another file's records.
      for (const eventKey of ownedEventKeys) {
        parseOptions.commitEventKey?.(eventKey)
      }

      const processedFile = processedFileInfo(filePath, reader.stats)
      const previous = parseOptions.resume?.previous
      const committedKeys = previous ? new Set(previous.ownedEventKeys) : ownedEventKeys
      if (previous) {
        for (const key of ownedEventKeys) {
          committedKeys.add(key)
        }
      }
      return {
        ...processedFile,
        ...(previous ? mergeRolloutProjections(previous, appended) : appended),
        ownedEventKeys: [...committedKeys],
        hasDeferredClaims: previous?.hasDeferredClaims || hasDeferredClaims,
        parseResumeState
      }
    } finally {
      await accumulator?.abort()
      await reader.handle.close()
    }
  }
}
