import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, stat, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const at = '2026-12-08T00:00:00.000Z'
const digest = (text) => createHash('sha256').update(text).digest('hex')

export async function verifyLegacyPaths({
  directory,
  evidence,
  executable,
  RustKnowledgeRuntime,
  KnowledgeStore,
  SyncDatabase,
  parseKnowledgeCard,
  renderKnowledgeCard,
  importLegacyKnowledge,
  checks
}) {
  const cases = [
    {
      name: 'unicode-forward',
      path: '笔记/café 😀.md',
      physical: '笔记/café 😀.md',
      accepted: true
    },
    {
      name: 'unicode-backslash',
      path: '笔记\\café 😀.md',
      physical: '笔记/café 😀.md',
      accepted: true
    },
    { name: 'unicode-normalization', path: '笔记/cafe\u0301 😀.md', physical: '笔记/café 😀.md' },
    {
      name: 'space-and-url-chars',
      path: 'notes #100%/card.md',
      physical: 'notes #100%/card.md',
      accepted: true
    },
    {
      name: 'mixed-slashes',
      path: 'notes\\sub/card.md',
      physical: 'notes/sub/card.md',
      accepted: true
    },
    {
      name: 'case-mismatch',
      path: 'notes/card.md',
      physical: 'notes/Card.md',
      accepted: false
    },
    { name: 'parent-traversal', path: '../outside.md', physical: 'safe.md', accepted: false },
    { name: 'backslash-traversal', path: '..\\outside.md', physical: 'safe.md', accepted: false },
    {
      name: 'mid-traversal',
      path: 'notes/../notes/card.md',
      physical: 'notes/card.md',
      accepted: false
    },
    { name: 'dot-component', path: './safe.md', physical: 'safe.md', accepted: false },
    { name: 'empty-component', path: 'notes//card.md', physical: 'notes/card.md', accepted: false },
    { name: 'trailing-slash', path: 'notes/', physical: 'notes/card.md', accepted: false },
    { name: 'nul-byte', path: 'safe\0.md', physical: 'safe.md', accepted: false },
    { name: 'absolute-path', path: '/outside.md', physical: 'safe.md', accepted: false },
    {
      name: 'unc-backslash',
      path: '\\\\server\\share\\card.md',
      physical: 'safe.md',
      accepted: false
    },
    { name: 'unc-slash', path: '//server/share/card.md', physical: 'safe.md', accepted: false },
    {
      name: 'windows-drive-backslash',
      path: 'C:\\outside.md',
      physical: 'C:/outside.md',
      accepted: false,
      rustExplicitRejectOnPosix: true
    },
    {
      name: 'windows-drive-slash',
      path: 'C:/outside.md',
      physical: 'C:/outside.md',
      accepted: false,
      rustExplicitRejectOnPosix: true
    },
    {
      name: 'windows-drive-relative',
      path: 'C:outside.md',
      physical: 'C:outside.md',
      accepted: false,
      rustExplicitRejectOnPosix: true
    },
    { name: 'missing-file', path: 'absent.md', physical: 'safe.md', accepted: false },
    { name: 'directory-file', path: 'notes', physical: 'notes/card.md', accepted: false },
    {
      name: 'source-checksum',
      path: 'safe.md',
      physical: 'safe.md',
      badSource: true,
      accepted: false
    },
    ...(process.platform !== 'win32'
      ? [
          {
            name: 'inside-file-link',
            path: 'link.md',
            physical: 'safe.md',
            link: 'file',
            accepted: false
          },
          {
            name: 'inside-directory-link',
            path: 'alias/card.md',
            physical: 'notes/card.md',
            link: 'directory',
            accepted: false
          },
          {
            name: 'outside-file-link',
            path: 'link.md',
            physical: 'safe.md',
            link: 'outside',
            accepted: false
          }
        ]
      : [])
  ]
  const results = []
  for (const format of ['workspace', 'index']) {
    for (const fixture of cases) {
      const root = join(directory, 'path-cases', format, fixture.name)
      const local = join(root, 'knowledge', 'local')
      await mkdir(local, { recursive: true })
      const donorPath =
        format === 'workspace' ? join(root, 'workspace.sqlite') : join(local, 'index.sqlite')
      const card = {
        id: 'path-card',
        type: 'note',
        title: '路径兼容',
        body: '中文与 emoji 😀',
        tags: [],
        sources: ['path-source'],
        links: [],
        importance: 0.6,
        createdBy: 'user',
        revision: 1,
        createdAt: at,
        updatedAt: at,
        extra: []
      }
      const text = renderKnowledgeCard(card)
      const good = { ...card, id: 'first-card', sources: [] }
      const goodText = renderKnowledgeCard(good)
      const physical = join(local, ...fixture.physical.split('/'))
      await mkdir(dirname(physical), { recursive: true })
      await writeFile(physical, text)
      await writeFile(join(local, 'first.md'), goodText)
      await writeFile(join(local, 'source.txt'), fixture.badSource ? 'corrupt source' : '原始来源')
      if (fixture.link === 'file') {
        await symlink(physical, join(local, 'link.md'))
      }
      if (fixture.link === 'directory') {
        await symlink(join(local, 'notes'), join(local, 'alias'))
      }
      if (fixture.link === 'outside') {
        await writeFile(join(root, 'outside.md'), text)
        await symlink(join(root, 'outside.md'), join(local, 'link.md'))
      }
      let accepted = fixture.accepted
      if (accepted === undefined) {
        const actual = await stat(physical)
        const alternate = await stat(join(local, fixture.path)).catch((error) => {
          if (error.code === 'ENOENT') {
            return null
          }
          throw error
        })
        accepted =
          alternate !== null && actual.dev === alternate.dev && actual.ino === alternate.ino
      }
      const donor = new SyncDatabase(donorPath)
      try {
        donor.exec('PRAGMA user_version = 1')
        if (format === 'workspace') {
          donor.exec(
            'PRAGMA application_id = 1146246734; CREATE TABLE records (family TEXT, id TEXT, revision INTEGER, body TEXT)'
          )
          const add = (family, id, body) =>
            donor
              .prepare('INSERT INTO records VALUES (?, ?, 1, ?)')
              .run(family, id, JSON.stringify(body))
          for (const [value, markdown, path] of [
            [good, goodText, 'first.md'],
            [card, text, fixture.path]
          ]) {
            add('knowledge:card', JSON.stringify(['local', value.id]), {
              account: 'local',
              card: parseKnowledgeCard(markdown),
              path,
              markdown,
              sha256: digest(markdown)
            })
          }
          add('knowledge:source', '["local","path-source"]', {
            account: 'local',
            id: 'path-source',
            kind: 'note',
            origin: 'fixture',
            author: 'user',
            captured_at: at,
            content_path: 'source.txt',
            sha256: digest('原始来源')
          })
        } else {
          donor.exec(
            'CREATE TABLE cards (id TEXT, revision INTEGER, markdown TEXT, path TEXT, file_sha TEXT); CREATE TABLE sources (id TEXT, kind TEXT, origin TEXT, author TEXT, captured_at TEXT, content_path TEXT, sha256 TEXT); CREATE TABLE revisions (seq INTEGER, card_id TEXT, before_revision INTEGER, after_revision INTEGER, before_markdown TEXT, after_markdown TEXT, action TEXT, actor TEXT, created_at REAL)'
          )
          for (const [value, markdown, path] of [
            [good, goodText, 'first.md'],
            [card, text, fixture.path]
          ]) {
            donor
              .prepare('INSERT INTO cards VALUES (?, 1, ?, ?, ?)')
              .run(value.id, markdown, path, digest(markdown))
          }
          donor
            .prepare('INSERT INTO sources VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run('path-source', 'note', 'fixture', 'user', at, 'source.txt', digest('原始来源'))
        }
      } finally {
        donor.close()
      }
      const donorHash = digest(await readFile(donorPath))
      const db = new SyncDatabase(join(root, 'old.sqlite'))
      const old = new KnowledgeStore(db)
      const runtime = new RustKnowledgeRuntime({ executable, database: join(root, 'rust.sqlite') })
      const result = { format, name: fixture.name, accepted, passed: false }
      try {
        const outcomes = await Promise.allSettled([
          importLegacyKnowledge(donorPath, db),
          runtime.importLegacy(donorPath)
        ])
        result.outcomes = outcomes.map((outcome) => ({
          status: outcome.status,
          ...(outcome.status === 'fulfilled'
            ? { value: outcome.value }
            : { error: outcome.reason.message })
        }))
        const expectedOldStatus =
          fixture.rustExplicitRejectOnPosix && process.platform !== 'win32'
            ? 'fulfilled'
            : accepted
              ? 'fulfilled'
              : 'rejected'
        const expectedRustStatus = accepted ? 'fulfilled' : 'rejected'
        result.comparison =
          expectedOldStatus === expectedRustStatus ? 'legacy-equivalence' : 'intentional-rejection'
        assert.equal(outcomes[0].status, expectedOldStatus, `${format}/${fixture.name}: old`)
        assert.equal(outcomes[1].status, expectedRustStatus, `${format}/${fixture.name}: Rust`)
        if (accepted) {
          assert.deepEqual(outcomes[1].value, { imported: 2, alreadyPresent: 0 })
          assert.deepEqual(outcomes[1].value, outcomes[0].value)
          assert.deepEqual(await runtime.read(card.id), old.read(card.id))
          assert.equal(await runtime.source(card.id, 'path-source'), '原始来源')
          assert.deepEqual(await runtime.importLegacy(donorPath), {
            imported: 0,
            alreadyPresent: 2
          })
        } else {
          if (expectedOldStatus === 'rejected') {
            assert.equal(old.search({ query: '' }).total, 0, 'old import rolls back the first card')
          }
          assert.equal(
            (await runtime.search({ query: '' })).total,
            0,
            'Rust import rolls back the first card'
          )
        }
        assert.equal(digest(await readFile(donorPath)), donorHash, 'donor remains unchanged')
        result.passed = true
      } catch (error) {
        result.failure = error.stack ?? String(error)
      } finally {
        await runtime.close()
        db.close()
      }
      results.push(result)
      checks.push({
        operation: 'legacy path and rollback compatibility',
        format,
        name: fixture.name,
        comparison: result.comparison,
        accepted
      })
    }
  }
  await mkdir(evidence, { recursive: true })
  await writeFile(
    join(evidence, 'legacy-paths.json'),
    `${JSON.stringify({ platform: process.platform, cases: results }, null, 2)}\n`
  )
  assert.deepEqual(
    results.filter((result) => !result.passed),
    []
  )
}
