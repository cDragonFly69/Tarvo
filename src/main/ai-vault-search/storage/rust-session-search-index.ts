import type { SessionFileCandidate } from '../../ai-vault/session-scanner-types'
import type {
  TranscriptMessage,
  TranscriptReadOutcome,
  TranscriptSessionIdentity
} from '../../ai-vault/transcripts/session-transcript-consumers'
import type { SessionSearchSnapshotRow } from '../worker/session-search-worker-protocol'
import { RustNdjsonStdioProcess } from './rust-ndjson-stdio-process'
import type {
  RustCompactionResult,
  RustRetentionDeleteResult,
  RustSessionSearchIndexOptions,
  RustToolPurgeResult,
  RustWriteCommitOutcome
} from './rust-session-search-index-types'
import type { SessionContentHash } from './session-search-content-hash'
import type {
  SessionSearchFileIdentity,
  SessionSearchIndexedFile
} from './session-search-file-cursor'
import type {
  SessionSearchFileState,
  SessionSearchResumableCursor,
  SessionSearchStateCounts
} from './session-search-store-types'

export type {
  RustCompactionResult,
  RustRetentionDeleteResult,
  RustSessionSearchIndexOptions,
  RustToolPurgeResult,
  RustWriteCommitOutcome
} from './rust-session-search-index-types'

/** Persistent `@tavro/process-host` client for `tavro-rust session-search-index` over NDJSON stdio. */
export class RustSessionSearchIndexClient {
  private readonly process: RustNdjsonStdioProcess

  constructor(options: RustSessionSearchIndexOptions) {
    const args = ['session-search-index', '--database', options.databasePath]
    if (options.commitChars !== undefined) {
      args.push('--commit-chars', String(options.commitChars))
    }
    this.process = new RustNdjsonStdioProcess({
      label: 'tavro-rust session-search-index',
      args,
      executable: options.executable,
      spawnProcess: options.spawnProcess
    })
  }

  async snapshot(path?: string): Promise<{
    rows: SessionSearchSnapshotRow[]
    counts: SessionSearchStateCounts
    generation: number
  }> {
    const raw = await this.process.send({
      op: 'snapshot',
      ...(path !== undefined ? { path } : {})
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns typed snapshot envelope.
    return {
      rows: raw.rows as SessionSearchSnapshotRow[],
      counts: raw.counts as SessionSearchStateCounts,
      generation: Number(raw.generation)
    }
  }

  async indexedFile(
    path: string,
    identity: SessionSearchFileIdentity
  ): Promise<SessionSearchIndexedFile | null> {
    const raw = await this.process.send({ op: 'indexedFile', path, identity })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns SessionSearchIndexedFile or null.
    return (raw.file ?? null) as SessionSearchIndexedFile | null
  }

  async coversTranscript(candidate: SessionFileCandidate): Promise<boolean> {
    return (await this.process.send({ op: 'coversTranscript', candidate })).covers === true
  }

  async resumableCursor(
    candidate: SessionFileCandidate
  ): Promise<SessionSearchResumableCursor | null> {
    const raw = await this.process.send({ op: 'resumableCursor', candidate })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns SessionSearchResumableCursor or null.
    return (raw.cursor ?? null) as SessionSearchResumableCursor | null
  }

  async setRetentionCutoffMs(cutoffMs: number | null): Promise<void> {
    await this.process.send({ op: 'setRetentionCutoff', cutoffMs })
  }

  async beginWrite(
    handle: number,
    candidate: SessionFileCandidate,
    mode: 'replace' | 'append',
    offset: number
  ): Promise<boolean> {
    const raw = await this.process.send({ op: 'begin', handle, candidate, mode, offset })
    return raw.accepted === true
  }

  async addMessages(
    handle: number,
    messages: readonly TranscriptMessage[],
    identity?: TranscriptSessionIdentity | null
  ): Promise<RustWriteCommitOutcome> {
    const raw = await this.process.send({
      op: 'addMessages',
      handle,
      messages,
      ...(identity !== undefined ? { identity } : {})
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustWriteCommitOutcome.
    return raw.result as RustWriteCommitOutcome
  }

  async addPrepared(
    handle: number,
    rows: readonly TranscriptMessage[],
    hash: SessionContentHash,
    identity?: TranscriptSessionIdentity | null
  ): Promise<RustWriteCommitOutcome> {
    const raw = await this.process.send({
      op: 'batch',
      handle,
      rows,
      hash,
      ...(identity !== undefined ? { identity } : {})
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustWriteCommitOutcome.
    return raw.result as RustWriteCommitOutcome
  }

  async finishWrite(
    handle: number,
    outcome: TranscriptReadOutcome,
    hash?: SessionContentHash,
    markCurrent = true
  ): Promise<RustWriteCommitOutcome> {
    const raw = await this.process.send({
      op: 'finish',
      handle,
      outcome,
      ...(hash !== undefined ? { hash } : {}),
      markCurrent
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustWriteCommitOutcome.
    return raw.result as RustWriteCommitOutcome
  }

  async discardWrite(handle: number): Promise<void> {
    await this.process.send({ op: 'discard', handle })
  }

  async removeFile(path: string): Promise<{ removedMessages: number; generation: number }> {
    const raw = await this.process.send({ op: 'remove', path })
    return { removedMessages: Number(raw.removedMessages), generation: Number(raw.generation) }
  }

  async setFileState(path: string, state: SessionSearchFileState, mtimeMs?: number): Promise<void> {
    await this.process.send({
      op: 'setFileState',
      path,
      state,
      ...(mtimeMs !== undefined ? { mtimeMs } : {})
    })
  }

  async stateCounts(): Promise<SessionSearchStateCounts> {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns SessionSearchStateCounts.
    return (await this.process.send({ op: 'stateCounts' })).counts as SessionSearchStateCounts
  }

  async generation(): Promise<{
    generation: number
    contentRevision: number
    incarnation: string
  }> {
    const raw = await this.process.send({ op: 'generation' })
    return {
      generation: Number(raw.generation),
      contentRevision: Number(raw.contentRevision),
      incarnation: String(raw.incarnation)
    }
  }

  async compactionDue(): Promise<boolean> {
    return (await this.process.send({ op: 'compactionDue' })).due === true
  }

  async compact(maxSteps?: number): Promise<RustCompactionResult> {
    const raw = await this.process.send({
      op: 'compact',
      ...(maxSteps !== undefined ? { maxSteps } : {})
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustCompactionResult.
    return raw.result as RustCompactionResult
  }

  async reclaimFreePages(pages?: number): Promise<number> {
    const raw = await this.process.send({
      op: 'reclaimFreePages',
      ...(pages !== undefined ? { pages } : {})
    })
    return Number(raw.reclaimedPages)
  }

  async purgeOlderThan(
    cutoffMs: number | null,
    reclaim = true
  ): Promise<RustRetentionDeleteResult> {
    const raw = await this.process.send({ op: 'purgeOlderThan', cutoffMs, reclaim })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustRetentionDeleteResult.
    return raw.result as RustRetentionDeleteResult
  }

  async drainOrphans(
    sessionRowId?: number
  ): Promise<{ deletedMessages: number; generation: number }> {
    const raw = await this.process.send({
      op: 'drainOrphans',
      ...(sessionRowId !== undefined ? { sessionRowId } : {})
    })
    return { deletedMessages: Number(raw.deletedMessages), generation: Number(raw.generation) }
  }

  async toolPurge(): Promise<RustToolPurgeResult> {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustToolPurgeResult.
    return (await this.process.send({ op: 'toolPurge' })).result as RustToolPurgeResult
  }

  close(): Promise<void> {
    return this.process.close()
  }
}
