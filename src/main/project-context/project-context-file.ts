import { z } from 'zod'
import { durableMemory, memoryIdentity } from './project-context-retrieval'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import {
  PROJECT_CONTEXT_MAX_ENTRIES,
  ProjectContextSnapshotSchema,
  type ProjectContextEntry
} from '../../shared/project-context/project-context-contract'

const PacketSchema = lazyZodSchema(() =>
  z.object({
    sessionId: z.string(),
    sessionName: z.string(),
    agent: z.string(),
    clientMessageId: z.string(),
    entries: z.array(z.object({ id: z.string(), revision: z.number().int().positive() })),
    preparedAt: z.number()
  })
)

export const ProjectContextFileSchema = lazyZodSchema(() =>
  ProjectContextSnapshotSchema.extend({
    schemaVersion: z.literal(1),
    packets: z.array(PacketSchema).max(512)
  })
)

export type ProjectContextFile = z.infer<typeof ProjectContextFileSchema>
export type ProjectContextPacket = z.infer<typeof PacketSchema>

export function retainedEntries(
  entries: Map<string, ProjectContextEntry>,
  file: ProjectContextFile
) {
  const overflow = entries.size - PROJECT_CONTEXT_MAX_ENTRIES
  const rows = [...entries.values()]
  if (overflow <= 0) {
    return rows
  }
  // Retain review decisions and outstanding packet references across recapture.
  const protectedIds = new Set(file.packets.flatMap((packet) => packet.entries.map(({ id }) => id)))
  for (const entry of file.entries) {
    if (entry.excluded || durableMemory(entry) || entries.get(entry.id)?.excluded) {
      protectedIds.add(entry.id)
    }
  }
  // Consolidate duplicate evidence before retiring unique history.
  const ordered = rows
    .filter((entry) => !protectedIds.has(entry.id))
    .sort((a, b) => a.updatedAt - b.updatedAt)
  const latest = new Map<string, string>()
  const duplicates: string[] = []
  for (const entry of ordered) {
    const key = JSON.stringify([memoryIdentity(entry), entry.status, entry.source.actor])
    const older = latest.get(key)
    if (older) {
      duplicates.push(older)
    }
    latest.set(key, entry.id)
  }
  const removed = new Set(duplicates.slice(0, overflow))
  for (const entry of ordered) {
    if (removed.size === overflow) {
      break
    }
    removed.add(entry.id)
  }
  return rows.filter(({ id }) => !removed.has(id))
}
