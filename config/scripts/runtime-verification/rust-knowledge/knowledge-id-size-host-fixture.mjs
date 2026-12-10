import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

const limit = 2 * 1024 * 1024
const sourceId = 'src_synthetic_size_limit'
const sourceText = '合成来源 🦐'

export function readFixturePersistence(database, id) {
  return {
    raw: database.prepare('SELECT * FROM knowledge_cards WHERE id = ?').get(id),
    revisions: database
      .prepare('SELECT * FROM knowledge_revisions WHERE card_id = ? ORDER BY revision')
      .all(id),
    sources: database
      .prepare('SELECT id, metadata, content, sha256 FROM knowledge_sources ORDER BY id')
      .all()
  }
}

function seed(SyncDatabase, KnowledgeStore, path, card, markdown) {
  const database = new SyncDatabase(path)
  try {
    database.exec(
      'PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA trusted_schema = OFF'
    )
    const original = new KnowledgeStore(database)
    database
      .prepare(
        'INSERT INTO knowledge_cards (id, revision, updated_at, markdown, sha256) VALUES (?, ?, ?, ?, ?)'
      )
      .run(
        card.id,
        card.revision,
        card.updatedAt,
        markdown,
        createHash('sha256').update(markdown).digest('hex')
      )
    const content = Buffer.from(sourceText)
    const metadata = {
      id: sourceId,
      kind: 'note',
      origin: 'desktop:fixture',
      author: 'fixture',
      capturedAt: card.createdAt
    }
    database
      .prepare('INSERT INTO knowledge_sources (id, metadata, content, sha256) VALUES (?, ?, ?, ?)')
      .run(
        sourceId,
        JSON.stringify(metadata),
        content,
        createHash('sha256').update(content).digest('hex')
      )
    assert.equal(original.read(card.id).revision, card.revision)
  } finally {
    database.close()
  }
}

export async function verifyOrdinaryIdByteLimit({
  directory,
  executable,
  RustKnowledgeRuntime,
  KnowledgeStore,
  SyncDatabase,
  parseKnowledgeCard,
  renderKnowledgeCard,
  markdown,
  checks,
  id
}) {
  const initial = {
    ...parseKnowledgeCard(markdown),
    id,
    revision: 1,
    title: 'Budget A',
    body: '界',
    sources: [sourceId]
  }
  initial.body += 'x'.repeat(limit - Buffer.byteLength(renderKnowledgeCard(initial)))
  const raw = renderKnowledgeCard(initial)
  assert.equal(Buffer.byteLength(raw), limit)

  const input = { id: initial.id, expectedRevision: 1, title: 'Budget B', body: initial.body }
  const oldPath = join(directory, `knowledge-${id}-size-legacy.sqlite`)
  seed(SyncDatabase, KnowledgeStore, oldPath, initial, raw)
  const oldDb = new SyncDatabase(oldPath)
  try {
    // Old production writer proves the same-sized edit is legal at the previous byte boundary.
    const edited = new KnowledgeStore(oldDb).save(input)
    assert.equal(edited.revision, 2)
    assert.equal(Buffer.byteLength(readFixturePersistence(oldDb, initial.id).raw.markdown), limit)
  } finally {
    oldDb.close()
  }

  const path = join(directory, `knowledge-${id}-size-rust.sqlite`)
  seed(SyncDatabase, KnowledgeStore, path, initial, raw)
  const runtime = new RustKnowledgeRuntime({ executable, database: path })
  const inspect = new SyncDatabase(path)
  try {
    assert.equal((await runtime.read(initial.id)).body, initial.body)
    const edited = await runtime.save(input)
    assert.equal(edited.revision, 2)
    const before = readFixturePersistence(inspect, initial.id)
    assert.equal(Buffer.byteLength(before.raw.markdown), limit)
    assert.equal(before.raw.markdown.split('\n')[1], `id: ${id}`)
    const revision = edited.history.find((entry) => entry.revision === 2)
    assert.ok(revision)
    assert.equal((await runtime.revision(initial.id, revision.id)).before, raw)

    await assert.rejects(
      runtime.save({ ...input, expectedRevision: 2, body: `${input.body}x` }),
      /2 MiB/
    )
    assert.deepEqual(readFixturePersistence(inspect, initial.id), before)
    assert.equal(await runtime.source(initial.id, sourceId), sourceText)
    assert.deepEqual(await runtime.read(initial.id), edited)
    checks.push({
      operation: 'Ordinary ID preserves 2 MiB byte boundary',
      id,
      exactLimit: limit,
      overLimitRejected: limit + 1
    })
  } finally {
    try {
      await runtime.close()
    } finally {
      inspect.close()
    }
  }
}
