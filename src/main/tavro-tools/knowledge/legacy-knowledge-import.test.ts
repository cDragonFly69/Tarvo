import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import { contentSHA256 } from '../tavro-tool-files'
import { autoImportLegacyKnowledgeIfEmpty } from './legacy-knowledge-discovery'
import { RustKnowledgeRuntime } from './rust-knowledge-runtime'

const time = '2026-11-10T00:00:00.000Z'

type TestLegacyCard = {
  id: string
  revision: number
  body: string
  type: 'note'
  title: string
  tags: string[]
  sources: string[]
  links: string[]
  importance: number
  createdBy: string
  createdAt: string
  updatedAt: string
}

function legacyCard(id: string, revision: number, body: string): TestLegacyCard {
  return {
    id,
    revision,
    body,
    type: 'note',
    title: '本机工作台',
    tags: ['项目'],
    sources: ['src_original'],
    links: [],
    importance: 0.6,
    createdBy: 'user',
    createdAt: time,
    updatedAt: time
  }
}

function renderCardMarkdown(card: TestLegacyCard): string {
  return [
    '---',
    `id: ${card.id}`,
    `type: ${card.type}`,
    `title: ${JSON.stringify(card.title)}`,
    `tags: ${JSON.stringify(card.tags)}`,
    `sources: ${JSON.stringify(card.sources)}`,
    `links: ${JSON.stringify(card.links)}`,
    `importance: ${JSON.stringify(card.importance)}`,
    `createdBy: ${JSON.stringify(card.createdBy)}`,
    `revision: ${JSON.stringify(card.revision)}`,
    `createdAt: ${JSON.stringify(card.createdAt)}`,
    `updatedAt: ${JSON.stringify(card.updatedAt)}`,
    '---',
    card.body.replace(/\n?$/, '\n')
  ].join('\n')
}

test('imports verified legacy cards atomically via Rust runtime and preserves source and revision after an edit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-legacy-knowledge-'))
  const folder = join(root, 'knowledge', 'local')
  const donorPath = join(root, 'workspace.sqlite')
  const targetPath = join(root, 'knowledge.sqlite')
  const donor = new DatabaseSync(donorPath)
  const runtime = new RustKnowledgeRuntime({
    executable: resolveRustRuntimePath(),
    database: targetPath
  })
  const card = legacyCard('kc_imported', 7, '中文检索与原始正文')
  const markdown = renderCardMarkdown(card)
  const mismatch = legacyCard('kc_mismatch', 1, '破损的记录')
  const mismatchMarkdown = renderCardMarkdown(mismatch)
  try {
    donor.exec(
      'PRAGMA user_version = 1; PRAGMA application_id = 1146246734; CREATE TABLE records (family TEXT, id TEXT, revision INTEGER, body TEXT)'
    )
    const add = (family: string, id: string, body: unknown) =>
      donor.prepare('INSERT INTO records VALUES (?, ?, 1, ?)').run(family, id, JSON.stringify(body))
    add('knowledge:card', '["local","kc_imported"]', {
      account: 'local',
      card,
      path: 'card.md',
      markdown,
      sha256: contentSHA256(markdown)
    })
    add('knowledge:card', '["local","kc_mismatch"]', {
      account: 'local',
      card: mismatch,
      path: 'mismatch.md',
      markdown: mismatchMarkdown,
      sha256: contentSHA256(mismatchMarkdown)
    })
    add('knowledge:source', '["local","src_original"]', {
      account: 'local',
      id: 'src_original',
      kind: 'note',
      author: 'user',
      origin: 'desktop:user',
      captured_at: time,
      content_path: 'source.md',
      sha256: contentSHA256('原始来源')
    })
    add('knowledge:revision', 'edited', {
      account: 'local',
      action: 'update',
      before: legacyCard(card.id, 6, '旧正文'),
      after: card,
      at: time
    })
    await mkdir(folder, { recursive: true })
    await Promise.all([
      writeFile(join(folder, 'card.md'), markdown),
      writeFile(join(folder, 'mismatch.md'), '损坏的内容'),
      writeFile(join(folder, 'source.md'), '原始来源')
    ])

    expect((await runtime.search({ query: '' })).total).toBe(0)
    await expect(runtime.importLegacy(donorPath)).rejects.toThrow()
    expect((await runtime.search({ query: '' })).total).toBe(0)

    await writeFile(join(folder, 'mismatch.md'), mismatchMarkdown)
    await expect(runtime.importLegacy(donorPath)).resolves.toEqual({
      imported: 2,
      alreadyPresent: 0
    })
    await expect(runtime.importLegacy(donorPath)).resolves.toEqual({
      imported: 0,
      alreadyPresent: 2
    })

    const searchResult = await runtime.search({ query: '中文 检索' })
    expect(searchResult.cards.map((result) => result.id)).toEqual([card.id])
    expect(await runtime.source(card.id, 'src_original')).toBe('原始来源')
    expect((await runtime.revision(card.id, 'edited')).before).toContain('旧正文')

    const saved = await runtime.save({
      id: card.id,
      expectedRevision: 7,
      title: '修改标题',
      body: '实测修改正文'
    })
    expect(saved.revision).toBe(8)

    await expect(
      runtime.save({ id: card.id, expectedRevision: 7, title: '旧版本', body: '不会写入' })
    ).rejects.toMatchObject({ code: -32010 })

    await runtime.close()

    const reopened = new RustKnowledgeRuntime({
      executable: resolveRustRuntimePath(),
      database: targetPath
    })
    try {
      const details = await reopened.read(card.id)
      expect(details).toMatchObject({ body: '实测修改正文', revision: 8 })
      expect(details.history.map((entry) => entry.revision)).toEqual([8, 7])
    } finally {
      await reopened.close()
    }
  } finally {
    donor.close()
    await runtime.close()
    await rm(root, { force: true, recursive: true })
  }
})

test('auto-discovers legacy RelayNative workspace on empty Rust store and handles Unicode filenames', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-auto-legacy-knowledge-'))
  const appData = join(root, 'appData')
  const relayDir = join(appData, 'RelayNative')
  const folder = join(relayDir, 'knowledge', 'local')
  const donorPath = join(relayDir, 'workspace.sqlite')
  const targetPath = join(root, 'knowledge.sqlite')
  await mkdir(folder, { recursive: true })
  const donor = new DatabaseSync(donorPath)
  const runtime = new RustKnowledgeRuntime({
    executable: resolveRustRuntimePath(),
    database: targetPath
  })
  const card = legacyCard('kc_unicode', 1, '带重音与假名文件名的卡片')
  const markdown = renderCardMarkdown(card)
  const nfcFilename = 'Guide-de-longévité-プログラマー.md'.normalize('NFC')
  try {
    donor.exec(
      'PRAGMA user_version = 1; PRAGMA application_id = 1146246734; CREATE TABLE records (family TEXT, id TEXT, revision INTEGER, body TEXT)'
    )
    const add = (family: string, id: string, body: unknown) =>
      donor.prepare('INSERT INTO records VALUES (?, ?, 1, ?)').run(family, id, JSON.stringify(body))
    add('knowledge:card', '["local","kc_unicode"]', {
      account: 'local',
      card,
      path: nfcFilename,
      markdown,
      sha256: contentSHA256(markdown)
    })
    add('knowledge:source', '["local","src_original"]', {
      account: 'local',
      id: 'src_original',
      kind: 'note',
      author: 'user',
      origin: 'desktop:user',
      captured_at: time,
      content_path: 'source.md',
      sha256: contentSHA256('原始来源')
    })
    await Promise.all([
      writeFile(join(folder, nfcFilename), markdown),
      writeFile(join(folder, 'source.md'), '原始来源')
    ])

    const imported = await autoImportLegacyKnowledgeIfEmpty(runtime, root, appData)
    expect(imported).toEqual({
      source: donorPath,
      imported: 1,
      alreadyPresent: 0
    })
    expect((await runtime.search({ query: '' })).total).toBe(1)
    expect(await autoImportLegacyKnowledgeIfEmpty(runtime, root, appData)).toBeNull()
  } finally {
    donor.close()
    await runtime.close()
    await rm(root, { force: true, recursive: true })
  }
})

test('rejects lone UTF-16 surrogates without terminating the persistent Rust runtime', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-knowledge-surrogate-'))
  const runtime = new RustKnowledgeRuntime({
    executable: resolveRustRuntimePath(),
    database: join(root, 'knowledge.sqlite')
  })
  try {
    await expect(runtime.search({ query: '\uD800' })).rejects.toThrow('孤立 UTF-16 代理项')
    expect(runtime.isAlive()).toBe(true)

    await expect(
      runtime.save({
        id: 'kc_lone',
        expectedRevision: 0,
        title: 'bad\uDFFFtitle',
        body: 'body'
      })
    ).rejects.toThrow('孤立 UTF-16 代理项')
    expect(runtime.isAlive()).toBe(true)

    const saved = await runtime.save({
      id: 'kc_ok',
      expectedRevision: 0,
      title: '正常标题 😀',
      body: '包含有效代理对的正文 😀'
    })
    expect(saved.revision).toBe(1)
    expect((await runtime.search({ query: '😀' })).total).toBe(1)
  } finally {
    await runtime.close()
    await rm(root, { force: true, recursive: true })
  }
})

test('enforces YAML collection tags, complex keys, JS Number rounding, cross-platform paths, and missing-binary errors via real Rust binary', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-knowledge-domain32-'))
  const targetPath = join(root, 'knowledge.sqlite')
  try {
    const missingRuntime = new RustKnowledgeRuntime({
      executable: join(root, 'missing-tavro-rust'),
      database: targetPath
    })
    await expect(missingRuntime.search({ query: '' })).rejects.toThrow()
    await missingRuntime.close()

    const runtime = new RustKnowledgeRuntime({
      executable: resolveRustRuntimePath(),
      database: targetPath
    })
    try {
      const importInvalidMarkdown = async (id: string, md: string) => {
        const sub = await mkdtemp(join(root, `invalid-${id}-`))
        const folder = join(sub, 'knowledge', 'local')
        const donorPath = join(sub, 'workspace.sqlite')
        await mkdir(folder, { recursive: true })
        const donor = new DatabaseSync(donorPath)
        try {
          donor.exec(
            'PRAGMA user_version = 1; PRAGMA application_id = 1146246734; CREATE TABLE records (family TEXT, id TEXT, revision INTEGER, body TEXT)'
          )
          const card = legacyCard(id, 1, '正文')
          donor.prepare('INSERT INTO records VALUES (?, ?, 1, ?)').run(
            'knowledge:card',
            JSON.stringify(['local', id]),
            JSON.stringify({
              account: 'local',
              card,
              path: 'card.md',
              markdown: md,
              sha256: contentSHA256(md)
            })
          )
          await writeFile(join(folder, 'card.md'), md)
          await expect(runtime.importLegacy(donorPath)).rejects.toThrow()
        } finally {
          donor.close()
        }
      }

      const base = renderCardMarkdown(legacyCard('kc_yaml_edge', 1, '正文'))
      for (const [label, invalidMd] of [
        ['set', base.replace('\n---\n', '\npersonalMemory: !!set {a: null}\n---\n')],
        ['omap', base.replace('\n---\n', '\npersonalMemory: !!omap [{a: 1}]\n---\n')],
        ['pairs', base.replace('\n---\n', '\npersonalMemory: !!pairs [{a: 1}]\n---\n')],
        ['map-key', base.replace('\n---\n', '\n? {a: 1}\n: val\n---\n')],
        ['seq-key', base.replace('\n---\n', '\n? [1, 2]\n: val\n---\n')],
        ['null-key', base.replace('\n---\n', '\npersonalMemory: {null: 1}\n---\n')]
      ]) {
        await importInvalidMarkdown(label, invalidMd)
      }

      // Cross-platform rejected paths & symlink escape in legacy import
      for (const [idx, badPath] of [
        'C:\\outside.md',
        'C:/outside.md',
        'C:outside.md',
        '\\\\server\\share\\card.md',
        '//server/share/card.md',
        '../outside.md'
      ].entries()) {
        const sub = await mkdtemp(join(root, `path-${idx}-`))
        const folder = join(sub, 'knowledge', 'local')
        const donorPath = join(sub, 'workspace.sqlite')
        await mkdir(folder, { recursive: true })
        const donor = new DatabaseSync(donorPath)
        try {
          donor.exec(
            'PRAGMA user_version = 1; PRAGMA application_id = 1146246734; CREATE TABLE records (family TEXT, id TEXT, revision INTEGER, body TEXT)'
          )
          const card = legacyCard(`kc_bad_path_${idx}`, 1, '正文')
          const md = renderCardMarkdown(card)
          donor.prepare('INSERT INTO records VALUES (?, ?, 1, ?)').run(
            'knowledge:card',
            JSON.stringify(['local', card.id]),
            JSON.stringify({
              account: 'local',
              card,
              path: badPath,
              markdown: md,
              sha256: contentSHA256(md)
            })
          )
          await expect(runtime.importLegacy(donorPath)).rejects.toThrow()
        } finally {
          donor.close()
        }
      }

      if (process.platform !== 'win32') {
        const sub = await mkdtemp(join(root, 'symlink-escape-'))
        const folder = join(sub, 'knowledge', 'local')
        const donorPath = join(sub, 'workspace.sqlite')
        await mkdir(folder, { recursive: true })
        await writeFile(join(sub, 'outside.md'), 'secret')
        await symlink(join(sub, 'outside.md'), join(folder, 'escape.md'))
        const donor = new DatabaseSync(donorPath)
        try {
          donor.exec(
            'PRAGMA user_version = 1; PRAGMA application_id = 1146246734; CREATE TABLE records (family TEXT, id TEXT, revision INTEGER, body TEXT)'
          )
          const card = legacyCard('kc_symlink', 1, '正文')
          card.sources = ['src_escape']
          const md = renderCardMarkdown(card)
          donor.prepare('INSERT INTO records VALUES (?, ?, 1, ?)').run(
            'knowledge:card',
            JSON.stringify(['local', card.id]),
            JSON.stringify({
              account: 'local',
              card,
              path: 'card.md',
              markdown: md,
              sha256: contentSHA256(md)
            })
          )
          donor.prepare('INSERT INTO records VALUES (?, ?, 1, ?)').run(
            'knowledge:source',
            JSON.stringify(['local', 'src_escape']),
            JSON.stringify({
              account: 'local',
              id: 'src_escape',
              kind: 'note',
              author: 'user',
              origin: 'desktop:user',
              captured_at: time,
              content_path: 'escape.md',
              sha256: contentSHA256('secret')
            })
          )
          await writeFile(join(folder, 'card.md'), md)
          await expect(runtime.importLegacy(donorPath)).rejects.toThrow()
        } finally {
          donor.close()
        }
      }

      // Valid card with tagged keys, special numbers, and JS-rounded huge integer imports cleanly
      const subOk = await mkdtemp(join(root, 'valid-edge-'))
      const folderOk = join(subOk, 'knowledge', 'local')
      const donorOkPath = join(subOk, 'workspace.sqlite')
      await mkdir(folderOk, { recursive: true })
      const donorOk = new DatabaseSync(donorOkPath)
      try {
        donorOk.exec(
          'PRAGMA user_version = 1; PRAGMA application_id = 1146246734; CREATE TABLE records (family TEXT, id TEXT, revision INTEGER, body TEXT)'
        )
        const card = {
          ...legacyCard('kc_edge_ok', 1, '特殊数值与标签键'),
          sources: [],
          personalMemory: {
            '123': 's',
            '1': 1,
            true: 'b',
            big: 9007199254740992,
            oct: 63,
            hex: 26,
            inf: null,
            ninf: null,
            nan: null,
            nz: 0
          }
        }
        const md = renderCardMarkdown(card).replace(
          '\n---\n',
          '\npersonalMemory: {!!str 123: "s", !!int "001": 1, true: "b", big: 9007199254740993, oct: 0o77, hex: 0x1a, inf: .inf, ninf: -.inf, nan: .nan, nz: -0.0}\n---\n'
        )
        donorOk.prepare('INSERT INTO records VALUES (?, ?, 1, ?)').run(
          'knowledge:card',
          JSON.stringify(['local', card.id]),
          JSON.stringify({
            account: 'local',
            card,
            path: 'card.md',
            markdown: md,
            sha256: contentSHA256(md)
          })
        )
        await writeFile(join(folderOk, 'card.md'), md)
        await expect(runtime.importLegacy(donorOkPath)).resolves.toEqual({
          imported: 1,
          alreadyPresent: 0
        })
        const readBack = await runtime.read(card.id)
        expect(readBack.id).toBe(card.id)
      } finally {
        donorOk.close()
      }
    } finally {
      await runtime.close()
    }
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})
