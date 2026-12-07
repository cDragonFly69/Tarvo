// Adapted from Dravion's desktop-knowledge.ts and workspace-knowledge-history.ts (Apache-2.0).
import { lstat, realpath } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  KNOWLEDGE_MAX_MARKDOWN_BYTES,
  KNOWLEDGE_MAX_SOURCE_BYTES,
  type KnowledgeImportResult
} from '../../../shared/dravion-tools/knowledge-contract'
import { assertRegularToolFile, readToolFile } from '../dravion-tool-files'
import SyncDatabase from '../../sqlite/sync-database'
import {
  contentSHA256,
  knowledgeCard,
  parseKnowledgeCard,
  renderKnowledgeCard
} from './knowledge-card'
import {
  KnowledgeStore,
  type KnowledgeRecord,
  type KnowledgeRevision,
  type KnowledgeSource
} from './knowledge-store'

const WORKSPACE_APPLICATION_ID = 0x4452564e
const LEGACY_ACCOUNT = 'local'
const CHECKSUM = lazyZodSchema(() => z.string().regex(/^[a-f0-9]{64}$/))
const INDEX_CARD = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    revision: z.number().int().positive(),
    markdown: z.string(),
    path: z.string(),
    file_sha: CHECKSUM
  })
)
const WORKSPACE_CARD = lazyZodSchema(() =>
  z.object({
    account: z.literal(LEGACY_ACCOUNT),
    card: knowledgeCard,
    markdown: z.string(),
    path: z.string(),
    sha256: CHECKSUM
  })
)
const SOURCE = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1),
    kind: z.string(),
    origin: z.string(),
    author: z.string(),
    captured_at: z.union([z.string().datetime({ offset: true }), z.number().finite()]),
    content_path: z.string(),
    sha256: CHECKSUM
  })
)
const ACTION = lazyZodSchema(() =>
  z.enum(['create', 'update', 'merge', 'delete', 'external-edit', 'undo'])
)
const INDEX_REVISION = lazyZodSchema(() =>
  z.object({
    seq: z.number().int().positive(),
    card_id: z.string(),
    before_revision: z.number().int().positive().nullable(),
    after_revision: z.number().int().positive().nullable(),
    before_markdown: z.string().nullable(),
    after_markdown: z.string().nullable(),
    action: ACTION,
    actor: z.string(),
    created_at: z.number().finite()
  })
)
const WORKSPACE_REVISION = lazyZodSchema(() =>
  z.object({
    account: z.literal(LEGACY_ACCOUNT),
    action: ACTION,
    before: knowledgeCard.nullable(),
    after: knowledgeCard.nullable(),
    at: z.string().datetime({ offset: true }),
    actor: z.string().optional()
  })
)

function workspaceFamily(db: SyncDatabase, family: string): { id: string; body: unknown }[] {
  return db
    .prepare('SELECT id, body FROM records WHERE family = ? ORDER BY rowid')
    .all(family)
    .flatMap((row) => {
      const id = z.string().parse(row.id)
      const body = z.record(z.string(), z.unknown()).parse(JSON.parse(z.string().parse(row.body)))
      const account =
        body.account ??
        (id.startsWith('[') ? z.array(z.unknown()).parse(JSON.parse(id))[0] : undefined)
      return account === LEGACY_ACCOUNT ? [{ id, body }] : []
    })
}

function indexedCards(db: SyncDatabase, workspace: boolean) {
  if (workspace) {
    return workspaceFamily(db, 'knowledge:card').map(({ id, body }) => {
      const row = WORKSPACE_CARD.parse(body)
      if (id !== JSON.stringify([LEGACY_ACCOUNT, row.card.id])) {
        throw new Error('知识索引与卡片身份不一致。')
      }
      return { ...row, id: row.card.id, revision: row.card.revision, file_sha: row.sha256 }
    })
  }
  return db
    .prepare('SELECT id, revision, markdown, path, file_sha FROM cards ORDER BY id')
    .all()
    .map((row) => INDEX_CARD.parse(row))
}

function indexedRevisions(db: SyncDatabase, workspace: boolean): KnowledgeRevision[] {
  const old = workspace
    ? workspaceFamily(db, 'desktop:knowledge-table:revisions').map(({ body }) => body)
    : db
        .prepare(
          'SELECT seq, card_id, before_revision, after_revision, before_markdown, after_markdown, action, actor, created_at FROM revisions ORDER BY seq'
        )
        .all()
  const history = old.flatMap((raw) => {
    const row = INDEX_REVISION.parse(raw)
    const before = row.before_markdown && parseKnowledgeCard(row.before_markdown)
    const after = row.after_markdown && parseKnowledgeCard(row.after_markdown)
    if (
      (before ? before.revision : null) !== row.before_revision ||
      (after ? after.revision : null) !== row.after_revision ||
      [before, after].some((card) => card && card.id !== row.card_id)
    ) {
      throw new Error('迁入的知识修订身份或版本不一致。')
    }
    const point = after || before
    return point && point.type !== 'memory'
      ? [
          {
            id: `legacy:${row.seq}`,
            cardId: row.card_id,
            revision: point.revision,
            action: row.action,
            actor: row.actor,
            createdAt: new Date(row.created_at * 1000).toISOString(),
            before: row.before_markdown,
            after: row.after_markdown
          }
        ]
      : []
  })
  if (workspace) {
    for (const { id, body } of workspaceFamily(db, 'knowledge:revision')) {
      const row = WORKSPACE_REVISION.parse(body)
      const card = row.after ?? row.before
      if (!card || (row.before && row.after && row.before.id !== row.after.id)) {
        throw new Error('迁入的知识修订缺少一致的卡片身份。')
      }
      if (card.type !== 'memory') {
        history.push({
          id,
          cardId: card.id,
          revision: card.revision,
          action: row.action,
          actor: row.actor ?? 'user',
          createdAt: row.at,
          before: row.before ? renderKnowledgeCard(row.before) : null,
          after: row.after ? renderKnowledgeCard(row.after) : null
        })
      }
    }
  }
  return history
}

export async function importLegacyKnowledge(
  file: string,
  target: SyncDatabase
): Promise<KnowledgeImportResult> {
  const workspace = basename(file) === 'workspace.sqlite'
  if (
    !workspace &&
    (basename(file) !== 'index.sqlite' || basename(dirname(file)) !== LEGACY_ACCOUNT)
  ) {
    throw new Error('请选择旧版 workspace.sqlite 或 knowledge/local/index.sqlite。')
  }
  await Promise.all([
    assertRegularToolFile(file),
    ...['-wal', '-shm', '-journal'].map((suffix) => assertRegularToolFile(file + suffix, true))
  ])
  const root = workspace ? join(dirname(file), 'knowledge', LEGACY_ACCOUNT) : dirname(file)
  const source = new SyncDatabase(file, { readonly: true, fileMustExist: true })
  try {
    source.exec('PRAGMA trusted_schema = OFF; BEGIN')
    if (
      source.pragma('user_version', { simple: true }) !== 1 ||
      (workspace && source.pragma('application_id', { simple: true }) !== WORKSPACE_APPLICATION_ID)
    ) {
      throw new Error('旧版知识库索引版本不受支持。')
    }
    const cards = indexedCards(source, workspace).filter(
      (row) => parseKnowledgeCard(row.markdown).type !== 'memory'
    )
    if (!cards.length) {
      return { imported: 0, alreadyPresent: 0 }
    }
    const stats = await lstat(root)
    const expectedRoot = workspace
      ? join(await realpath(dirname(file)), 'knowledge', LEGACY_ACCOUNT)
      : await realpath(dirname(file))
    if (
      !stats.isDirectory() ||
      stats.isSymbolicLink() ||
      relative(expectedRoot, await realpath(root)) !== ''
    ) {
      throw new Error('旧版知识库目录必须是真实目录。')
    }
    const history = Map.groupBy(indexedRevisions(source, workspace), (row) => row.cardId)
    const sources = new Map(
      (workspace
        ? workspaceFamily(source, 'knowledge:source').map(({ body }) => body)
        : source
            .prepare(
              'SELECT id, kind, origin, author, captured_at, content_path, sha256 FROM sources ORDER BY id'
            )
            .all()
      ).map((raw) => {
        const row = SOURCE.parse(raw)
        return [row.id, row] as const
      })
    )
    const result = { imported: 0, alreadyPresent: 0 }
    const store = new KnowledgeStore(target)
    const loadSource = async (id: string): Promise<KnowledgeSource> => {
      const row = sources.get(id)
      if (!row) {
        throw new Error('知识原始来源缺失。')
      }
      const content = await readToolFile(root, row.content_path, KNOWLEDGE_MAX_SOURCE_BYTES)
      if (contentSHA256(content) !== row.sha256) {
        throw new Error('知识原始来源与 SHA-256 不一致。')
      }
      const { kind, origin, author, sha256, captured_at: at } = row
      return {
        id,
        kind,
        origin,
        author,
        sha256,
        capturedAt: typeof at === 'number' ? new Date(at * 1000).toISOString() : at,
        content
      }
    }
    target.exec('BEGIN IMMEDIATE')
    try {
      const importedSources = new Set<string>()
      for (const row of cards) {
        const bytes = await readToolFile(root, row.path, KNOWLEDGE_MAX_MARKDOWN_BYTES)
        const markdown = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
        if (row.markdown !== markdown || row.file_sha !== contentSHA256(bytes)) {
          throw new Error('知识卡片正文与旧索引不一致。')
        }
        const card = parseKnowledgeCard(markdown)
        if (
          card.id !== row.id ||
          card.revision !== row.revision ||
          ('card' in row && !isDeepStrictEqual(card, row.card))
        ) {
          throw new Error('知识卡片正文、身份或修订与旧索引不一致。')
        }
        const record: KnowledgeRecord = { card, markdown, sha256: row.file_sha }
        if (store.hasCard(card.id)) {
          if (store.record(card.id).sha256 !== record.sha256) {
            throw new Error(`知识卡片 ${card.id} 已有不同版本，整个导入未写入。`)
          }
          result.alreadyPresent++
          continue
        }
        for (const id of card.sources) {
          if (!importedSources.has(id)) {
            store.putSource(await loadSource(id))
            importedSources.add(id)
          }
        }
        store.putCard(record)
        for (const revision of history.get(card.id) ?? []) {
          store.putRevision(revision)
        }
        result.imported++
      }
      target.exec('COMMIT')
      return result
    } catch (error) {
      target.exec('ROLLBACK')
      throw error
    }
  } finally {
    source.close()
  }
}
