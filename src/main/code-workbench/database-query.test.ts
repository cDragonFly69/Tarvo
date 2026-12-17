import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { catalog, inspectTable, validateQuery } from '../../shared/code-workbench/database'
import { executeQuery } from './database-query'
it('reads quoted tables and refuses writes, attachments and stacked statements', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tcode-'))
  try {
    const file = join(dir, 'test.db')
    const db = new DatabaseSync(file)
    db.exec('CREATE TABLE "a""b" (id INTEGER); INSERT INTO "a""b" VALUES (42)')
    db.close()
    const query = (sql: string) =>
      executeQuery({ connection: { driver: 'sqlite', id: 'sample' }, file, sql })
    expect((await query(catalog.sqlite)).rows).toEqual([['a"b']])
    expect((await query(inspectTable('sqlite', 'a"b', false))).rows).toEqual([['42']])
    expect((await query(inspectTable('sqlite', 'a"b', true))).columns).toEqual(['id · INTEGER'])
    for (const sql of [
      'ATTACH DATABASE x AS y',
      'DELETE FROM items',
      'SELECT 1; DROP TABLE items',
      'SELECT load_extension(1)'
    ]) {
      await expect(query(sql)).rejects.toThrow()
    }
    expect(() => validateQuery('mysql', 'SELECT 1 /*! INTO OUTFILE */')).toThrow()
    expect(validateQuery('postgres', "SELECT ';';")).toBe("SELECT ';'")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
