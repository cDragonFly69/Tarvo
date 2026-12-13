import type { AgentJournalCursor } from '../../../shared/agent-session/journal/agent-session-journal-identity'
import { RustNdjsonStdioProcess } from '../../ai-vault-search/storage/rust-ndjson-stdio-process'
import type { DeletedChat } from '../chat-deletion/deleted-chats'
import type { JournalStoredRow } from './durable-rows/journal-row-table'
import type { JournalCursorRange, JournalResume } from './replay/journal-cursor'
import type {
  RustJournalCompactionStateResult,
  RustJournalContextReadSince,
  RustJournalDomainRetiredResult,
  RustJournalEpochVerification,
  RustJournalPageReclaimResult,
  RustJournalReplaceEpochResult,
  RustJournalRowInsertInput,
  RustSessionJournalOptions
} from './rust-session-journal-types'

export type {
  RustJournalCompactionStateResult,
  RustJournalContextReadSince,
  RustJournalDomainRetiredResult,
  RustJournalEpochVerification,
  RustJournalPageReclaimResult,
  RustJournalReplaceEpochResult,
  RustJournalRowInsertInput,
  RustSessionJournalOptions
} from './rust-session-journal-types'

/** Persistent `@tavro/process-host` client for `tavro-rust session-journal` over NDJSON stdio. */
export class RustSessionJournalClient {
  private readonly process: RustNdjsonStdioProcess

  constructor(options: RustSessionJournalOptions) {
    this.process = new RustNdjsonStdioProcess({
      label: 'tavro-rust session-journal',
      args: ['session-journal', '--database', options.databasePath],
      executable: options.executable,
      spawnProcess: options.spawnProcess
    })
  }

  async info(): Promise<{ readOnly: boolean }> {
    return { readOnly: (await this.process.send({ op: 'info' })).readOnly === true }
  }

  async readSessionEpoch(sessionId: string): Promise<string | null> {
    const raw = await this.process.send({ op: 'readSessionEpoch', sessionId })
    return typeof raw.epoch === 'string' ? raw.epoch : null
  }

  async readRowsAfter(
    sessionId: string,
    epoch: string,
    afterSeq: number,
    limit?: number
  ): Promise<JournalStoredRow[]> {
    const raw = await this.process.send({
      op: 'readRowsAfter',
      sessionId,
      epoch,
      afterSeq,
      ...(limit !== undefined ? { limit } : {})
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns JournalStoredRow[].
    return raw.rows as JournalStoredRow[]
  }

  async verifyEpoch(
    sessionId: string,
    maxSupportedVersion?: number
  ): Promise<RustJournalEpochVerification> {
    const raw = await this.process.send({
      op: 'verifyEpoch',
      sessionId,
      ...(maxSupportedVersion !== undefined ? { maxSupportedVersion } : {})
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustJournalEpochVerification.
    return raw.verification as RustJournalEpochVerification
  }

  async contextEpoch(epoch: string, boundary: number): Promise<string> {
    return String((await this.process.send({ op: 'contextEpoch', epoch, boundary })).contextEpoch)
  }

  async resolveResume(
    range: JournalCursorRange,
    cursor: AgentJournalCursor
  ): Promise<JournalResume> {
    const raw = await this.process.send({ op: 'resolveResume', range, cursor })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns JournalResume.
    return raw.resume as JournalResume
  }

  async findSequenceGap(
    sequences: readonly number[],
    expectedFirst: number
  ): Promise<{ gapAt: number } | null> {
    const raw = await this.process.send({ op: 'findSequenceGap', sequences, expectedFirst })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns { gapAt } | null.
    return (raw.gap ?? null) as { gapAt: number } | null
  }

  async readContextSince(
    sessionId: string,
    cursor: AgentJournalCursor,
    limit?: number,
    oldestSequence?: number
  ): Promise<RustJournalContextReadSince> {
    const raw = await this.process.send({
      op: 'readContextSince',
      sessionId,
      cursor,
      ...(limit !== undefined ? { limit } : {}),
      ...(oldestSequence !== undefined ? { oldestSequence } : {})
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustJournalContextReadSince.
    return raw.result as RustJournalContextReadSince
  }

  async publishSessionEpoch(sessionId: string, workspaceId: string, epoch: string): Promise<void> {
    await this.process.send({ op: 'publishSessionEpoch', sessionId, workspaceId, epoch })
  }

  async insertRow(sessionId: string, row: RustJournalRowInsertInput): Promise<number> {
    return Number((await this.process.send({ op: 'insertRow', sessionId, row })).bytes)
  }

  async insertRowsBatch(
    sessionId: string,
    rows: readonly RustJournalRowInsertInput[]
  ): Promise<{ inserted: number; bytes: number }> {
    const raw = await this.process.send({ op: 'insertRowsBatch', sessionId, rows })
    return { inserted: Number(raw.inserted), bytes: Number(raw.bytes) }
  }

  async replaceEpoch(
    sessionId: string,
    workspaceId: string,
    newEpoch: string,
    rows: readonly RustJournalRowInsertInput[],
    deletePreviousEpoch = false
  ): Promise<RustJournalReplaceEpochResult> {
    const raw = await this.process.send({
      op: 'replaceEpoch',
      sessionId,
      workspaceId,
      newEpoch,
      rows,
      deletePreviousEpoch
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustJournalReplaceEpochResult.
    return raw.result as RustJournalReplaceEpochResult
  }

  async deleteEpochRows(sessionId: string, epoch: string): Promise<number> {
    return Number((await this.process.send({ op: 'deleteEpochRows', sessionId, epoch })).deleted)
  }

  async pruneExpiredOperations(now: number): Promise<string[]> {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns string[].
    return (await this.process.send({ op: 'pruneExpiredOperations', now })).prunedKeys as string[]
  }

  async pruneDomainRetiredPage(
    sessionId: string,
    epoch: string | null,
    generation: number,
    heldEpochs: readonly string[] = []
  ): Promise<RustJournalDomainRetiredResult> {
    const raw = await this.process.send({
      op: 'pruneDomainRetiredPage',
      sessionId,
      epoch,
      generation,
      heldEpochs
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustJournalDomainRetiredResult.
    return raw.result as RustJournalDomainRetiredResult
  }

  async reclaimPage(): Promise<RustJournalPageReclaimResult> {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustJournalPageReclaimResult.
    return (await this.process.send({ op: 'reclaimPage' })).result as RustJournalPageReclaimResult
  }

  async compactionState(): Promise<RustJournalCompactionStateResult> {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustJournalCompactionStateResult.
    return (await this.process.send({ op: 'compactionState' }))
      .result as RustJournalCompactionStateResult
  }

  async completeCompaction(now: number): Promise<RustJournalCompactionStateResult> {
    const raw = await this.process.send({ op: 'completeCompaction', now })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns RustJournalCompactionStateResult.
    return raw.result as RustJournalCompactionStateResult
  }

  async writeDeletedChat(chat: DeletedChat): Promise<void> {
    await this.process.send({ op: 'writeDeletedChat', chat })
  }

  async readDeletedChats(): Promise<DeletedChat[]> {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust protocol returns DeletedChat[].
    return (await this.process.send({ op: 'readDeletedChats' })).chats as DeletedChat[]
  }

  close(): Promise<void> {
    return this.process.close()
  }
}
