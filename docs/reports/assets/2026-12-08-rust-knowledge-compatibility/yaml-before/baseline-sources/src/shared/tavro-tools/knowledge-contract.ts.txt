import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const knowledgeCardType = lazyZodSchema(() =>
  z.enum([
    'concept',
    'qa',
    'problem',
    'project',
    'video',
    'skill',
    'insight',
    'delivery',
    'review',
    'note',
    'memory'
  ])
)
export const knowledgeCardId = lazyZodSchema(() => z.string().regex(/^[A-Za-z0-9_.-]{1,160}$/))
export const KNOWLEDGE_RECENT_LIMIT = 60
export const KNOWLEDGE_MAX_QUERY_LENGTH = 8000
export const KNOWLEDGE_MAX_MARKDOWN_BYTES = 2 * 1024 * 1024
export const KNOWLEDGE_MAX_SOURCE_BYTES = 32 * 1024 * 1024

export const knowledgeSearchInput = lazyZodSchema(() =>
  z.strictObject({
    query: z.string().trim().max(KNOWLEDGE_MAX_QUERY_LENGTH),
    type: knowledgeCardType.exclude(['memory']).optional()
  })
)

export const knowledgeSaveInput = lazyZodSchema(() =>
  z.strictObject({
    id: knowledgeCardId,
    expectedRevision: z.number().int().nonnegative(),
    title: z.string().trim().min(1).max(1000),
    body: z.string().trim().min(1).max(KNOWLEDGE_MAX_MARKDOWN_BYTES)
  })
)

export type KnowledgeSearchInput = z.infer<typeof knowledgeSearchInput>
export type KnowledgeSaveInput = z.infer<typeof knowledgeSaveInput>
export type KnowledgeCardSummary = {
  id: string
  revision: number
  type: Exclude<z.infer<typeof knowledgeCardType>, 'memory'>
  title: string
  tags: string[]
  project?: string
  updatedAt: string
  snippet: string
}

export type KnowledgeSourceSummary = {
  id: string
  kind: string
  origin: string
  author: string
  capturedAt: string
}

export type KnowledgeCardDetails = KnowledgeCardSummary & {
  body: string
  sources: KnowledgeSourceSummary[]
  history: { id: string; revision: number; action: string; createdAt: string; actor: string }[]
}

export type KnowledgeSearchResult = { total: number; cards: KnowledgeCardSummary[] }
export type KnowledgeImportResult = { imported: number; alreadyPresent: number }
export type KnowledgeRevisionText = { before: string | null; after: string | null }
