// Adapted from Dravion packages/workspace-core/src/knowledge-card.ts (Apache-2.0).
import { createHash } from 'node:crypto'
import { parse } from 'yaml'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  KNOWLEDGE_MAX_MARKDOWN_BYTES,
  knowledgeCardId,
  knowledgeCardType
} from '../../../shared/dravion-tools/knowledge-contract'

export const knowledgeCard = lazyZodSchema(() =>
  z.object({
    id: knowledgeCardId,
    type: knowledgeCardType,
    title: z.string().min(1).max(1000),
    body: z.string().max(KNOWLEDGE_MAX_MARKDOWN_BYTES),
    tags: z.array(z.string()).default([]),
    sources: z.array(z.string()).default([]),
    links: z.array(z.string()).default([]),
    project: z.string().optional(),
    importance: z.number().min(0).max(1),
    createdBy: z.string(),
    revision: z.number().int().positive(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    personalMemory: z.record(z.string(), z.unknown()).optional(),
    extra: z.array(z.string()).default([])
  })
)
export type KnowledgeCard = z.infer<typeof knowledgeCard>

export const contentSHA256 = (value: string | Uint8Array): string =>
  createHash('sha256').update(value).digest('hex')

export function parseKnowledgeCard(markdown: string): KnowledgeCard {
  const known = new Set(Object.keys(knowledgeCard.shape))
  const text = markdown.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')
  const match = /^---\n([\s\S]*?)\n[ \t]*---[ \t]*\n([\s\S]*)$/.exec(text)
  if (!match) {
    throw new Error('知识卡片缺少完整的 YAML 头。')
  }
  const values = z
    .record(z.string(), z.unknown())
    .parse(parse(match[1], { maxAliasCount: 0, uniqueKeys: true }))
  const extra: string[] = []
  let preserve = false
  for (const line of match[1].split('\n')) {
    const key = /^([^\s:#][^:]*):/.exec(line)?.[1]?.trim()
    if (key) {
      preserve = !known.has(key)
    }
    if (preserve) {
      extra.push(line)
    }
  }
  const personalMemory = values.personalMemory
  return knowledgeCard.parse({
    ...values,
    extra,
    body: match[2].replace(/^\n/, '').replace(/\n$/, ''),
    ...(typeof personalMemory === 'string' ? { personalMemory: JSON.parse(personalMemory) } : {})
  })
}

export function renderKnowledgeCard(card: KnowledgeCard): string {
  const row = knowledgeCard.parse(card)
  const lines = [
    '---',
    `id: ${row.id}`,
    `type: ${row.type}`,
    `title: ${JSON.stringify(row.title)}`,
    `tags: ${JSON.stringify(row.tags)}`
  ]
  if (row.project) {
    lines.push(`project: ${JSON.stringify(row.project)}`)
  }
  for (const key of [
    'sources',
    'links',
    'importance',
    'createdBy',
    'revision',
    'createdAt',
    'updatedAt'
  ] as const) {
    lines.push(`${key}: ${JSON.stringify(row[key])}`)
  }
  if (row.personalMemory) {
    lines.push(`personalMemory: ${JSON.stringify(JSON.stringify(row.personalMemory))}`)
  }
  return [...lines, ...row.extra, '---', row.body.replace(/\n?$/, '\n')].join('\n')
}
