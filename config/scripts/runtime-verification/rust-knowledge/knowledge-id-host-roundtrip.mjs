import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import {
  readFixturePersistence,
  verifyOrdinaryIdByteLimit
} from './knowledge-id-size-host-fixture.mjs'

const legacyId = '001'
const quotedIds = ['0', 'false', '0x10', '.nan', '-']
const plainIds = ['-0x10', '-0o7']
const updatedAt = '2026-12-09T00:00:00.000Z'
const markdown = [
  '---',
  "id: '001'",
  'type: note',
  'title: "原有笔记"',
  'tags: []',
  'sources: []',
  'links: []',
  'importance: 0.6',
  'createdBy: "user"',
  'revision: 1',
  `createdAt: "${updatedAt}"`,
  `updatedAt: "${updatedAt}"`,
  '---',
  '旧版可读的合成笔记',
  ''
].join('\n')

async function usingRuntime(RustKnowledgeRuntime, executable, database, verify) {
  const runtime = new RustKnowledgeRuntime({ executable, database })
  try {
    return await verify(runtime)
  } finally {
    await runtime.close()
  }
}

export async function verifyKnowledgeWriterIds(host) {
  const {
    directory,
    executable,
    RustKnowledgeRuntime,
    KnowledgeStore,
    SyncDatabase,
    parseKnowledgeCard,
    checks
  } = host
  const path = join(directory, 'knowledge-writer-ids.sqlite')
  assert.equal(parseKnowledgeCard(markdown).id, legacyId)
  const database = new SyncDatabase(path)
  try {
    database.exec(
      'PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA trusted_schema = OFF'
    )
    const original = new KnowledgeStore(database)
    // Imported, already-quoted Markdown; the legacy writer cannot create this numeric-shaped ID.
    database
      .prepare(
        'INSERT INTO knowledge_cards (id, revision, updated_at, markdown, sha256) VALUES (?, ?, ?, ?, ?)'
      )
      .run(legacyId, 1, updatedAt, markdown, createHash('sha256').update(markdown).digest('hex'))
    assert.equal(original.record(legacyId).markdown, markdown)
    assert.equal(original.read(legacyId).id, legacyId)
  } finally {
    database.close()
  }

  const ids = [...quotedIds, ...plainIds]
  const firstRevision = new Map()
  await usingRuntime(RustKnowledgeRuntime, executable, path, async (runtime) => {
    for (const id of ids) {
      const row = await runtime.save({
        id,
        expectedRevision: 0,
        title: `合成 ${id}`,
        body: '合成内容'
      })
      assert.equal(row.id, id)
      assert.equal(row.revision, 1)
      firstRevision.set(id, row)
    }
    assert.equal((await runtime.read(legacyId)).id, legacyId)
  })

  const finalRevision = new Map()
  await usingRuntime(RustKnowledgeRuntime, executable, path, async (runtime) => {
    for (const id of [...ids, legacyId]) {
      const first = await runtime.read(id)
      if (id !== legacyId) {
        assert.deepEqual(first, firstRevision.get(id))
      }
      const updated = await runtime.save({
        id,
        expectedRevision: 1,
        title: first.title,
        body: '重启后修改'
      })
      assert.equal(updated.id, id)
      assert.equal(updated.revision, 2)
      if (id === legacyId) {
        const revision = updated.history.find((entry) => entry.revision === 2)
        assert.ok(revision)
        const text = await runtime.revision(id, revision.id)
        assert.equal(text.before, markdown)
        assert.equal(parseKnowledgeCard(text.after).id, id)
      }
      finalRevision.set(id, updated)
    }
  })

  await usingRuntime(RustKnowledgeRuntime, executable, path, async (runtime) => {
    const db = new SyncDatabase(path)
    try {
      const legacy = new KnowledgeStore(db)
      for (const [id, card] of finalRevision) {
        assert.deepEqual(await runtime.read(id), card)
        assert.deepEqual(legacy.read(id), card)
        const before = readFixturePersistence(db, id)
        const plain = plainIds.includes(id)
        assert.equal(before.raw.markdown.split('\n')[1], `id: ${plain ? id : JSON.stringify(id)}`)
        checks.push({ operation: 'Knowledge writer ID after real child restart', id, plain })
        const edit = { id, expectedRevision: card.revision, title: '旧写入器修改', body: card.body }
        if (id === '0' || id === legacyId) {
          assert.throws(() => legacy.save(edit), /string/)
          assert.deepEqual(readFixturePersistence(db, id), before)
          assert.deepEqual(await runtime.read(id), card)
          checks.push({ operation: 'Legacy writer ID failure leaves all rows unchanged', id })
        } else if (plain) {
          const changed = legacy.save(edit)
          assert.equal(changed.revision, 3)
          assert.deepEqual(await runtime.read(id), changed)
          assert.equal(readFixturePersistence(db, id).raw.markdown.split('\n')[1], `id: ${id}`)
          checks.push({ operation: 'Legacy writer plain ID read through live Rust host', id })
        }
      }
    } finally {
      db.close()
    }
  })

  // Guard a normal UI ID and a radix-looking string accepted by both production readers.
  for (const id of ['kc_size_boundary', '0b1', '-0x10']) {
    await verifyOrdinaryIdByteLimit({ ...host, markdown, id })
  }
}
