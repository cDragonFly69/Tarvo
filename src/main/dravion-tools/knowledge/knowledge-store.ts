import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  KNOWLEDGE_MAX_MARKDOWN_BYTES,
  KNOWLEDGE_RECENT_LIMIT,
  type KnowledgeCardDetails,
  type KnowledgeRevisionText,
  type KnowledgeSaveInput,
  type KnowledgeSearchInput,
  type KnowledgeSearchResult,
  type KnowledgeSourceSummary
} from '../../../shared/dravion-tools/knowledge-contract'
import { redactString } from '../../../shared/observability/redactor'
import type SyncDatabase from '../../sqlite/sync-database'
import {
  contentSHA256,
  parseKnowledgeCard,
  renderKnowledgeCard,
  type KnowledgeCard
} from './knowledge-card'

import { searchKnowledgeCards, summarizeKnowledgeCard } from './knowledge-query'

const sourceMetadata = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1),
    kind: z.string(),
    origin: z.string(),
    author: z.string(),
    capturedAt: z.string()
  })
)

export type KnowledgeRecord = { card: KnowledgeCard; markdown: string; sha256: string }
export type KnowledgeSource = KnowledgeSourceSummary & { content: Uint8Array; sha256: string }
export type KnowledgeRevision = KnowledgeRevisionText & {
  id: string
  cardId: string
  revision: number
  action: string
  createdAt: string
  actor: string
}

const cardRow = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    revision: z.number(),
    markdown: z.string(),
    sha256: z.string()
  })
)
const revisionRow = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    revision: z.number(),
    action: z.string(),
    createdAt: z.string(),
    actor: z.string()
  })
)

function verifiedCard(raw: unknown): KnowledgeCard {
  const row = cardRow.parse(raw)
  const card = parseKnowledgeCard(row.markdown)
  if (
    card.id !== row.id ||
    card.revision !== row.revision ||
    card.type === 'memory' ||
    contentSHA256(row.markdown) !== row.sha256
  ) {
    throw new Error('知识正文、身份或修订与索引不一致。')
  }
  return card
}

export class KnowledgeStore {
  private recent: { version: unknown; total: number; cards: KnowledgeCard[] } | undefined

  constructor(private readonly db: SyncDatabase) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS knowledge_cards (
        id TEXT PRIMARY KEY, revision INTEGER NOT NULL, updated_at TEXT NOT NULL,
        markdown TEXT NOT NULL, sha256 TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS knowledge_cards_recent ON knowledge_cards (updated_at DESC, id DESC);
      CREATE TABLE IF NOT EXISTS knowledge_sources (
        id TEXT PRIMARY KEY, metadata TEXT NOT NULL, content BLOB NOT NULL, sha256 TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS knowledge_revisions (
        card_id TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL, action TEXT NOT NULL,
        changed_at TEXT NOT NULL, actor TEXT NOT NULL, before_markdown TEXT, after_markdown TEXT,
        PRIMARY KEY (card_id, id)
      );
    `)
  }

  search(input: KnowledgeSearchInput): KnowledgeSearchResult {
    // R87 indexes only the recent window in the reader. Ranking follows WorkspaceKnowledgeIndex.
    const version = this.db.pragma('data_version', { simple: true })
    if (!this.recent || this.recent.version !== version) {
      this.recent = {
        version,
        total: z
          .number()
          .parse(this.db.prepare('SELECT COUNT(*) AS total FROM knowledge_cards').get()?.total),
        cards: this.db
          .prepare(
            'SELECT id, revision, markdown, sha256 FROM knowledge_cards ORDER BY updated_at DESC, id DESC LIMIT ?'
          )
          .all(KNOWLEDGE_RECENT_LIMIT)
          .map(verifiedCard)
      }
    }
    const cards = searchKnowledgeCards(this.recent.cards, input)
    return { total: this.recent.total, cards }
  }

  read(id: string): KnowledgeCardDetails {
    const { card } = this.record(id)
    const sources = card.sources.map((sourceId) => {
      const raw = this.db
        .prepare('SELECT metadata FROM knowledge_sources WHERE id = ?')
        .get(sourceId)
      if (!raw || typeof raw.metadata !== 'string') {
        throw new Error('知识原始来源缺失。')
      }
      const metadata = sourceMetadata.parse(JSON.parse(raw.metadata))
      if (metadata.id !== sourceId) {
        throw new Error('知识原始来源身份不一致。')
      }
      return metadata
    })
    const history = this.db
      .prepare(
        'SELECT id, revision, action, changed_at AS createdAt, actor FROM knowledge_revisions WHERE card_id = ? ORDER BY changed_at DESC, revision DESC'
      )
      .all(id)
      .map((row) => revisionRow.parse(row))
    return { ...summarizeKnowledgeCard(card), body: card.body, sources, history }
  }

  source(cardId: string, sourceId: string): string {
    if (!this.record(cardId).card.sources.includes(sourceId)) {
      throw new Error('该来源不属于这张卡片。')
    }
    const row = this.db
      .prepare('SELECT content, sha256 FROM knowledge_sources WHERE id = ?')
      .get(sourceId)
    if (!(row?.content instanceof Uint8Array) || contentSHA256(row.content) !== row.sha256) {
      throw new Error('知识原始来源与 SHA-256 不一致。')
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(row.content)
  }

  revision(cardId: string, revisionId: string): KnowledgeRevisionText {
    const row = this.db
      .prepare(
        'SELECT before_markdown AS before, after_markdown AS after FROM knowledge_revisions WHERE card_id = ? AND id = ?'
      )
      .get(cardId, revisionId)
    return z.object({ before: z.string().nullable(), after: z.string().nullable() }).parse(row)
  }

  record(id: string): KnowledgeRecord {
    const row = this.db
      .prepare('SELECT id, revision, markdown, sha256 FROM knowledge_cards WHERE id = ?')
      .get(id)
    if (!row) {
      throw new Error('找不到知识卡片。')
    }
    return { ...cardRow.parse(row), card: verifiedCard(row) }
  }

  save(input: KnowledgeSaveInput): KnowledgeCardDetails {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const stored = this.db
        .prepare('SELECT id, revision, markdown, sha256 FROM knowledge_cards WHERE id = ?')
        .get(input.id)
      const before = stored && verifiedCard(stored)
      if ((before?.revision ?? 0) !== input.expectedRevision) {
        throw new Error('知识卡片已被修改，请重新读取。')
      }
      const title = redactString(input.title)
      const body = redactString(input.body)
      if (!before || before.title !== title || before.body !== body) {
        const at = new Date().toISOString()
        const sourceId = `src_${randomUUID()}`
        const document = before ?? {
          id: input.id,
          type: 'note' as const,
          revision: 0,
          createdBy: 'user',
          createdAt: at,
          importance: 0.6,
          tags: [],
          links: [],
          sources: [sourceId],
          extra: []
        }
        const revision = document.revision + 1
        const card = { ...document, title, body, revision, updatedAt: at }
        const markdown = renderKnowledgeCard(card)
        if (Buffer.byteLength(markdown) > KNOWLEDGE_MAX_MARKDOWN_BYTES) {
          throw new Error('知识卡片超过 2 MiB 文件上限。')
        }
        if (!before) {
          this.putSource({
            id: sourceId,
            kind: 'note',
            origin: 'desktop:user',
            author: 'user',
            capturedAt: at,
            content: Buffer.from(body),
            sha256: contentSHA256(body)
          })
        }
        this.putCard({ card, markdown, sha256: contentSHA256(markdown) })
        this.putRevision({
          id: randomUUID(),
          cardId: card.id,
          revision,
          action: before ? 'update' : 'create',
          actor: 'user',
          createdAt: at,
          before: typeof stored?.markdown === 'string' ? stored.markdown : null,
          after: markdown
        })
      }
      const result = this.read(input.id)
      this.db.exec('COMMIT')
      this.recent = undefined
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  hasCard(id: string): boolean {
    return this.db.prepare('SELECT 1 FROM knowledge_cards WHERE id = ?').get(id) !== undefined
  }

  putCard({ card, markdown, sha256 }: KnowledgeRecord): void {
    const updatedAt = new Date(card.updatedAt).toISOString()
    this.db
      .prepare(
        `INSERT INTO knowledge_cards (id, revision, updated_at, markdown, sha256) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, updated_at = excluded.updated_at, markdown = excluded.markdown, sha256 = excluded.sha256`
      )
      .run(card.id, card.revision, updatedAt, markdown, sha256)
  }

  putSource({ content, sha256, ...metadata }: KnowledgeSource): void {
    const existing = this.db
      .prepare('SELECT metadata, sha256 FROM knowledge_sources WHERE id = ?')
      .get(metadata.id)
    if (
      existing &&
      (existing.sha256 !== sha256 || existing.metadata !== JSON.stringify(metadata))
    ) {
      throw new Error('知识原始来源 ID 与已有记录冲突。')
    }
    this.db
      .prepare(
        'INSERT OR IGNORE INTO knowledge_sources (id, metadata, content, sha256) VALUES (?, ?, ?, ?)'
      )
      .run(metadata.id, JSON.stringify(metadata), content, sha256)
  }

  putRevision(revision: KnowledgeRevision): void {
    this.db
      .prepare(
        'INSERT INTO knowledge_revisions (card_id, id, revision, action, changed_at, actor, before_markdown, after_markdown) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        revision.cardId,
        revision.id,
        revision.revision,
        revision.action,
        revision.createdAt,
        revision.actor,
        revision.before,
        revision.after
      )
  }
}
