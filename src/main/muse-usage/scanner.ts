import { stat } from 'node:fs/promises'
import {
  attributeUsageEvent,
  type UsageEventAttribution
} from '../usage/worktree-attribution/usage-event-attribution'
import { museUsageAggregation } from './muse-usage-aggregation'
import { createRustUsageAccumulator } from '../usage/rollups/rust-usage-aggregation'
import { readJsonlRawBatchesFromOffset } from '../usage/source-input/jsonl/jsonl-line-offsets'
import {
  batchRawUsageLines,
  MAX_RAW_USAGE_LINE_BYTES
} from '../usage/source-input/jsonl/rust-usage-record-batches'
import { decodeMuseRawBatch } from './rust-muse-records'
import type { UsageScanWorktreeRef } from '../usage/provider-lifecycle/usage-provider-contract'
import {
  createUsageWorktreeResolver,
  type UsageWorktreeResolver
} from '../usage/worktree-attribution/usage-worktree-resolver'
import { listMuseSessionLogFiles, type MuseSessionLogRef } from './muse-session-log-discovery'
import type {
  MuseUsageAttributedEvent,
  MuseUsageParseContext,
  MuseUsageDailyAggregate,
  MuseUsageMetric,
  MuseUsagePersistedFile,
  MuseUsageProcessedFile,
  MuseUsageSession
} from './types'

const YIELD_EVERY_FILES = 10
// Retained frames can expand each input line into many events.
const RAW_BATCH_TARGET_BYTES = 128 * 1024

type MuseSessionLogInfo = MuseSessionLogRef & MuseUsageProcessedFile

type MuseUsageFileParseInput = {
  info: MuseUsageProcessedFile
  sessionId: string
  inheritedCwd: string | null
  resolveWorktree: UsageWorktreeResolver
  claimEventKey: (eventKey: string) => boolean
}

async function yieldToEventLoop(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve))
}

async function statSessionLog(ref: MuseSessionLogRef): Promise<MuseSessionLogInfo | null> {
  try {
    const fileStat = await stat(ref.path)
    return fileStat.isFile() ? { ...ref, mtimeMs: fileStat.mtimeMs, size: fileStat.size } : null
  } catch {
    // Session directories may precede logs or use --no-session-log.
    return null
  }
}

export async function parseMuseUsageFile(
  input: MuseUsageFileParseInput
): Promise<MuseUsagePersistedFile> {
  let context: MuseUsageParseContext = {
    sessionId: input.sessionId,
    cwd: input.inheritedCwd,
    currentModel: null
  }
  const ownedEventKeys = new Set<string>()
  let hasDeferredClaims = false
  const accumulator = createRustUsageAccumulator<MuseUsageAttributedEvent, MuseUsageMetric>(
    'muse',
    'retained',
    { rawRecords: true }
  )
  try {
    const lines = readJsonlRawBatchesFromOffset(
      input.info.path,
      0,
      undefined,
      MAX_RAW_USAGE_LINE_BYTES
    )
    for await (const rows of batchRawUsageLines(lines, RAW_BATCH_TARGET_BYTES)) {
      const partialTail = !rows.at(-1)!.terminated
      const batch = decodeMuseRawBatch(
        await accumulator.parseRawBatch(
          rows.map((row) => row.raw),
          context,
          partialTail
        ),
        rows.length,
        partialTail
      )
      context = batch.context
      const attributions: (UsageEventAttribution & { index: number })[] = []
      for (const parsed of batch.events) {
        if (!input.claimEventKey(parsed.eventKey)) {
          hasDeferredClaims = true
          continue
        }
        ownedEventKeys.add(parsed.eventKey)
        const attributed = attributeUsageEvent(parsed, input.resolveWorktree)
        if (attributed) {
          attributions.push(attributed)
        }
      }
      await accumulator.attributeRawRecords(attributions)
    }
    return {
      path: input.info.path,
      mtimeMs: input.info.mtimeMs,
      size: input.info.size,
      ...(await accumulator.finalize()),
      ownedEventKeys: [...ownedEventKeys],
      hasDeferredClaims,
      sessionCwd: context.cwd,
      inheritedCwd: input.inheritedCwd
    }
  } finally {
    await accumulator.abort()
  }
}

export async function scanMuseUsageFiles(
  worktrees: UsageScanWorktreeRef[],
  previousProcessedFiles: MuseUsagePersistedFile[],
  onFilesScanned?: (count: number) => void,
  sessionsDir?: string
): Promise<{
  processedFiles: MuseUsagePersistedFile[]
  sessions: MuseUsageSession[]
  dailyAggregates: MuseUsageDailyAggregate[]
}> {
  const refs = await listMuseSessionLogFiles(sessionsDir)
  const previousByPath = new Map(previousProcessedFiles.map((file) => [file.path, file]))
  const resolveWorktree = await createUsageWorktreeResolver(worktrees)

  const logs: MuseSessionLogInfo[] = []
  for (const [index, ref] of refs.entries()) {
    const info = await statSessionLog(ref)
    if (info) {
      logs.push(info)
    }
    if ((index + 1) % YIELD_EVERY_FILES === 0) {
      await yieldToEventLoop()
    }
  }

  const currentPaths = new Set(logs.map((log) => log.path))
  // Deleted owners free claims; reparse only files that previously deferred to them.
  const lostOwnerPath = previousProcessedFiles.some(
    (file) => !currentPaths.has(file.path) && file.ownedEventKeys.length > 0
  )
  const eventOwnerByKey = new Map<string, string>()
  const claimFor =
    (path: string) =>
    (eventKey: string): boolean => {
      const owner = eventOwnerByKey.get(eventKey)
      if (owner !== undefined && owner !== path) {
        return false
      }
      eventOwnerByKey.set(eventKey, path)
      return true
    }

  const isStatUnchanged = (log: MuseSessionLogInfo): boolean => {
    const previous = previousByPath.get(log.path)
    const mustReclaimDeferred = lostOwnerPath && previous?.hasDeferredClaims !== false
    return (
      previous !== undefined &&
      !mustReclaimDeferred &&
      previous.mtimeMs === log.mtimeMs &&
      previous.size === log.size
    )
  }
  // Register retained ownership before reparsing so other files cannot steal claims.
  for (const log of logs) {
    if (isStatUnchanged(log)) {
      for (const eventKey of previousByPath.get(log.path)?.ownedEventKeys ?? []) {
        if (!eventOwnerByKey.has(eventKey)) {
          eventOwnerByKey.set(eventKey, log.path)
        }
      }
    }
  }

  const processedByPath = new Map<string, MuseUsagePersistedFile>()
  const cwdBySession = new Map<string, string | null>()
  let parsedCount = 0

  // Resolve parents first: subagent logs omit workspace context.
  for (const pass of [false, true]) {
    const passLogs = logs.filter((log) => log.isSubagent === pass)
    const toParse: { log: MuseSessionLogInfo; inheritedCwd: string | null }[] = []
    for (const log of passLogs) {
      const inheritedCwd = log.isSubagent ? (cwdBySession.get(log.sessionId) ?? null) : null
      const previous = previousByPath.get(log.path)
      if (previous && isStatUnchanged(log) && previous.inheritedCwd === inheritedCwd) {
        processedByPath.set(log.path, previous)
      } else {
        toParse.push({ log, inheritedCwd })
      }
    }

    for (const { log, inheritedCwd } of toParse) {
      try {
        processedByPath.set(
          log.path,
          await parseMuseUsageFile({
            info: log,
            sessionId: log.sessionId,
            inheritedCwd,
            resolveWorktree,
            claimEventKey: claimFor(log.path)
          })
        )
      } catch (error) {
        // Failed files cannot own events and suppress a readable copy in the same scan.
        for (const [key, owner] of eventOwnerByKey) {
          if (owner === log.path) {
            eventOwnerByKey.delete(key)
          }
        }
        const errCode = error instanceof Error && 'code' in error ? error.code : null
        const errSyscall =
          error instanceof Error && 'syscall' in error && typeof error.syscall === 'string'
            ? error.syscall
            : null
        const errPath =
          error instanceof Error && 'path' in error && typeof error.path === 'string'
            ? error.path
            : null
        // Never swallow spawn ENOENT/EACCES/EPERM from a missing tavro-rust binary; only skip vanished log files.
        const isVanishedLogFile =
          (errCode === 'ENOENT' || errCode === 'EACCES' || errCode === 'EPERM') &&
          !(errSyscall !== null && errSyscall.startsWith('spawn')) &&
          (errPath === null || errPath === log.path)
        if (!isVanishedLogFile) {
          throw error
        }
      }
      onFilesScanned?.(1)
      parsedCount++
      if (parsedCount % YIELD_EVERY_FILES === 0) {
        await yieldToEventLoop()
      }
    }

    if (!pass) {
      for (const log of passLogs) {
        cwdBySession.set(log.sessionId, processedByPath.get(log.path)?.sessionCwd ?? null)
      }
    }
  }

  const processedFiles: MuseUsagePersistedFile[] = []
  const sessionsById = new Map<string, MuseUsageSession>()
  const dailyByKey = new Map<string, MuseUsageDailyAggregate>()
  for (const log of logs) {
    const processed = processedByPath.get(log.path)
    if (!processed) {
      continue
    }
    processedFiles.push(processed)
    museUsageAggregation.mergeSessions(sessionsById, processed.sessions)
    museUsageAggregation.mergeDailyAggregates(dailyByKey, processed.dailyAggregates)
  }

  return {
    processedFiles,
    sessions: museUsageAggregation.finalizeSessions(sessionsById),
    dailyAggregates: museUsageAggregation.sortDailyAggregates(dailyByKey)
  }
}
