import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { AtomicSnapshotWriter } from '../persistence/atomic-snapshot-writer'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'
import {
  PROJECT_CONTEXT_EVIDENCE,
  projectContextScopeKey,
  type ProjectContextEntry,
  type ProjectContextScope,
  type ProjectContextSnapshot
} from '../../shared/project-context/project-context-contract'
import {
  ProjectContextFileSchema,
  retainedEntries,
  type ProjectContextFile,
  type ProjectContextPacket
} from './project-context-file'
export type { ProjectContextPacket } from './project-context-file'
export type ProjectContextCandidate = Omit<
  ProjectContextEntry,
  'revision' | 'excluded' | 'receipts'
>
export type ProjectContextSourceRevision = {
  sessionId: string
  itemId: string
  itemRevision: number
}
const MAX_FILE_BYTES = 16 * 1024 * 1024

export class ProjectContextStore {
  constructor(private readonly directory: string) {}

  private file(scope: ProjectContextScope): string {
    const key = createHash('sha256').update(projectContextScopeKey(scope)).digest('hex')
    return join(this.directory, `${key}.json`)
  }

  private async read(scope: ProjectContextScope): Promise<ProjectContextFile> {
    let bytes: Buffer
    try {
      const handle = await open(this.file(scope), 'r')
      try {
        const { size } = await handle.stat()
        if (size > MAX_FILE_BYTES) {
          throw new Error('Project context exceeds its storage limit.')
        }
        bytes = Buffer.alloc(size)
        const result = await handle.read(bytes, 0, size, 0)
        if (result.bytesRead !== size) {
          throw new Error('Project context file changed while reading.')
        }
      } finally {
        await handle.close()
      }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        throw error
      }
      return { schemaVersion: 1, scope, revision: 0, enabled: true, entries: [], packets: [] }
    }
    if (bytes.length > MAX_FILE_BYTES) {
      throw new Error('Project context exceeds its storage limit.')
    }
    const data = ProjectContextFileSchema.parse(JSON.parse(bytes.toString('utf8')))
    if (projectContextScopeKey(data.scope) !== projectContextScopeKey(scope)) {
      throw new Error('Project context belongs to another project or host.')
    }
    return { ...data, scope }
  }

  async snapshot(scope: ProjectContextScope): Promise<ProjectContextSnapshot> {
    const { schemaVersion: _version, packets: _packets, ...snapshot } = await this.read(scope)
    return snapshot
  }

  private change<T>(
    scope: ProjectContextScope,
    mutate: (file: ProjectContextFile) => { file: ProjectContextFile; result: T }
  ): Promise<T> {
    const path = this.file(scope)
    return withFileTransactionLock(path, async () => {
      const before = await this.read(scope)
      const { file, result } = mutate(before)
      if (file !== before) {
        const valid = ProjectContextFileSchema.parse(file)
        const text = JSON.stringify(valid)
        if (Buffer.byteLength(text) > MAX_FILE_BYTES) {
          throw new Error('Project context exceeds its storage limit.')
        }
        const writer = new AtomicSnapshotWriter(() => path, {
          fileMode: 0o600,
          directoryMode: 0o700
        })
        try {
          await writer.write(() => text)
        } finally {
          writer.close()
        }
      }
      return result
    })
  }

  retireSources(
    scope: ProjectContextScope,
    sessionId: string,
    itemIds: readonly string[],
    now: number
  ): Promise<void> {
    if (itemIds.length === 0) {
      return Promise.resolve()
    }
    const removed = new Set(itemIds)
    return this.change(scope, (file) => {
      let changed = false
      const entries = file.entries.map((entry) => {
        if (
          entry.source.sessionId !== sessionId ||
          !removed.has(entry.source.itemId) ||
          entry.excluded
        ) {
          return entry
        }
        changed = true
        return { ...entry, excluded: true, revision: entry.revision + 1, updatedAt: now }
      })
      return {
        file: changed ? { ...file, entries, revision: file.revision + 1 } : file,
        result: undefined
      }
    })
  }

  capture(
    scope: ProjectContextScope,
    candidates: readonly ProjectContextCandidate[],
    sources: readonly ProjectContextSourceRevision[] = []
  ): Promise<void> {
    if (candidates.length === 0 && sources.length === 0) {
      return Promise.resolve()
    }
    return this.change(scope, (file) => {
      if (!file.enabled) {
        return { file, result: undefined }
      }
      const entries = new Map(file.entries.map((entry) => [entry.id, entry]))
      let changed = false
      for (const candidate of candidates) {
        const previous = entries.get(candidate.id)
        if (previous && previous.source.itemRevision >= candidate.source.itemRevision) {
          continue
        }
        entries.set(candidate.id, {
          ...candidate,
          revision: (previous?.revision ?? 0) + 1,
          excluded: previous?.excluded ?? false,
          receipts: previous?.receipts ?? [],
          ...(previous?.reviewedAt !== undefined &&
          previous.summary === candidate.summary &&
          previous.kind === candidate.kind &&
          previous.source.actor === candidate.source.actor &&
          previous.source.digest === candidate.source.digest
            ? {
                status: previous.status,
                evidence: previous.evidence,
                reviewedAt: previous.reviewedAt
              }
            : {})
        })
        changed = true
      }
      const liveIds = new Set(candidates.map((candidate) => candidate.id))
      for (const entry of entries.values()) {
        const replacement = sources.find(
          (source) =>
            source.sessionId === entry.source.sessionId && source.itemId === entry.source.itemId
        )
        if (
          liveIds.has(entry.id) ||
          !replacement ||
          replacement.itemRevision <= entry.source.itemRevision
        ) {
          continue
        }
        entries.set(entry.id, {
          ...entry,
          excluded: true,
          revision: entry.revision + 1,
          source: { ...entry.source, itemRevision: replacement.itemRevision }
        })
        changed = true
      }
      return {
        file: changed
          ? { ...file, revision: file.revision + 1, entries: retainedEntries(entries, file) }
          : file,
        result: undefined
      }
    })
  }

  async setEnabled(scope: ProjectContextScope, expectedRevision: number, enabled: boolean) {
    await this.change(scope, (file) => {
      if (file.revision !== expectedRevision) {
        throw new Error('Project context changed. Refresh before saving.')
      }
      return { file: { ...file, enabled, revision: file.revision + 1 }, result: undefined }
    })
    return this.snapshot(scope)
  }

  async review(
    scope: ProjectContextScope,
    id: string,
    expectedRevision: number,
    action: 'exclude' | 'include' | 'confirm',
    now: number
  ) {
    await this.change(scope, (file) => {
      const entry = file.entries.find((candidate) => candidate.id === id)
      if (!entry || entry.revision !== expectedRevision) {
        throw new Error('This context item changed. Refresh before reviewing it.')
      }
      const revised: ProjectContextEntry = {
        ...entry,
        revision: entry.revision + 1,
        updatedAt: now,
        ...(action === 'confirm'
          ? {
              status: 'confirmed',
              evidence: PROJECT_CONTEXT_EVIDENCE.reviewed,
              reviewedAt: now
            }
          : { excluded: action === 'exclude' })
      }
      return {
        file: {
          ...file,
          revision: file.revision + 1,
          entries: file.entries.map((item) => (item.id === id ? revised : item))
        },
        result: undefined
      }
    })
    return this.snapshot(scope)
  }

  prepare(
    scope: ProjectContextScope,
    make: (snapshot: ProjectContextSnapshot) => { text: string; packet: ProjectContextPacket }
  ): Promise<string> {
    return this.change(scope, (file) => {
      const { text, packet } = make(file)
      const packets = file.packets.filter(
        (previous) =>
          previous.sessionId !== packet.sessionId ||
          previous.clientMessageId !== packet.clientMessageId
      )
      // An unacknowledged send remains unknown; discarding old packet tracking cannot claim delivery.
      return { file: { ...file, packets: [...packets.slice(-511), packet] }, result: text }
    })
  }

  received(
    scope: ProjectContextScope,
    sessionId: string,
    clientMessageId: string,
    receivedAt: number
  ): Promise<void> {
    return this.change(scope, (file) => {
      const packet = file.packets.find(
        (p) => p.sessionId === sessionId && p.clientMessageId === clientMessageId
      )
      if (!packet) {
        return { file, result: undefined }
      }
      const revisions = new Map(packet.entries.map((entry) => [entry.id, entry.revision]))
      const entries = file.entries.map((entry) => {
        const revision = revisions.get(entry.id)
        if (revision === undefined) {
          return entry
        }
        const receipts = entry.receipts.filter(
          (r) => r.sessionId !== sessionId || r.revision !== revision
        )
        return {
          ...entry,
          receipts: [
            ...receipts.slice(-127),
            {
              sessionId,
              sessionName: packet.sessionName,
              agent: packet.agent,
              revision,
              receivedAt
            }
          ]
        }
      })
      return {
        file: {
          ...file,
          revision: file.revision + 1,
          entries,
          packets: file.packets.filter((p) => p !== packet)
        },
        result: undefined
      }
    })
  }
}
