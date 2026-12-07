import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import SyncDatabase from '../../sqlite/sync-database'
import { contentSHA256, renderKnowledgeCard, type KnowledgeCard } from './knowledge-card'
import { KnowledgeStore } from './knowledge-store'
import { autoImportLegacyKnowledgeIfEmpty } from './legacy-knowledge-discovery'
import { importLegacyKnowledge } from './legacy-knowledge-import'

const time = '2026-11-10T00:00:00.000Z'
function legacyCard(id: string, revision: number, body: string): KnowledgeCard {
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
    updatedAt: time,
    extra: []
  }
}

test('imports verified legacy cards atomically and preserves source and revision after an edit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-legacy-knowledge-'))
  const folder = join(root, 'knowledge', 'local')
  const donorPath = join(root, 'workspace.sqlite')
  const targetPath = join(root, 'knowledge.sqlite')
  const donor = new DatabaseSync(donorPath)
  const target = new SyncDatabase(targetPath)
  const store = new KnowledgeStore(target)
  const card = legacyCard('kc_imported', 7, '中文检索与原始正文')
  const markdown = renderKnowledgeCard(card)
  const mismatch = legacyCard('kc_mismatch', 1, '破损的记录')
  const mismatchMarkdown = renderKnowledgeCard(mismatch)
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

    expect(store.search({ query: '' }).total).toBe(0)
    const importer = new SyncDatabase(targetPath)
    try {
      await expect(importLegacyKnowledge(donorPath, importer)).rejects.toThrow('旧索引不一致')
      expect(store.search({ query: '' }).total).toBe(0)
      await writeFile(join(folder, 'mismatch.md'), mismatchMarkdown)
      await expect(importLegacyKnowledge(donorPath, importer)).resolves.toEqual({
        imported: 2,
        alreadyPresent: 0
      })
      await expect(importLegacyKnowledge(donorPath, importer)).resolves.toEqual({
        imported: 0,
        alreadyPresent: 2
      })
    } finally {
      importer.close()
    }

    expect(store.search({ query: '中文 检索' }).cards.map((result) => result.id)).toEqual([card.id])
    expect(store.source(card.id, 'src_original')).toBe('原始来源')
    expect(store.revision(card.id, 'edited').before).toContain('旧正文')
    expect(
      store.save({ id: card.id, expectedRevision: 7, title: '修改标题', body: '实测修改正文' })
        .revision
    ).toBe(8)
    expect(() =>
      store.save({ id: card.id, expectedRevision: 7, title: '旧版本', body: '不会写入' })
    ).toThrow('已被修改')
    const reopenedDatabase = new SyncDatabase(targetPath)
    try {
      const reopened = new KnowledgeStore(reopenedDatabase)
      expect(reopened.read(card.id)).toMatchObject({ body: '实测修改正文', revision: 8 })
      expect(reopened.read(card.id).history.map((entry) => entry.revision)).toEqual([8, 7])
    } finally {
      reopenedDatabase.close()
    }
  } finally {
    donor.close()
    target.close()
    await rm(root, { force: true, recursive: true })
  }
})

test('auto-discovers legacy RelayNative workspace on empty store and handles Unicode filenames', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-auto-legacy-knowledge-'))
  const appData = join(root, 'appData')
  const relayDir = join(appData, 'RelayNative')
  const folder = join(relayDir, 'knowledge', 'local')
  const donorPath = join(relayDir, 'workspace.sqlite')
  const targetPath = join(root, 'knowledge.sqlite')
  await mkdir(folder, { recursive: true })
  const donor = new DatabaseSync(donorPath)
  const target = new SyncDatabase(targetPath)
  const store = new KnowledgeStore(target)
  const card = legacyCard('kc_unicode', 1, '带重音与假名文件名的卡片')
  const markdown = renderKnowledgeCard(card)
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

    const imported = await autoImportLegacyKnowledgeIfEmpty(target, appData)
    expect(imported).toEqual({
      source: donorPath,
      imported: 1,
      alreadyPresent: 0
    })
    expect(store.search({ query: '' }).total).toBe(1)
    expect(await autoImportLegacyKnowledgeIfEmpty(target, appData)).toBeNull()
  } finally {
    donor.close()
    target.close()
    await rm(root, { force: true, recursive: true })
  }
})
