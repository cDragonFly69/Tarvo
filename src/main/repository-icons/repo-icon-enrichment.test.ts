import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { Repo } from '../../shared/repository/repo-types'
import { enrichMissingRepoIcons } from './repo-icon-enrichment'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)
let root = ''
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('fills in only icons nobody has set, never a cleared or chosen one', async () => {
  root = mkdtempSync(join(tmpdir(), 'tavro-repo-icons-'))
  const repo = (id: string, extra: Partial<Repo>): Repo => {
    const path = join(root, id)
    mkdirSync(join(path, 'web/public'), { recursive: true })
    writeFileSync(join(path, 'web/public/logo.png'), PNG)
    return { id, path, displayName: id, badgeColor: '', addedAt: 1, ...extra }
  }
  const repos = [
    repo('unset', {}),
    repo('cleared', { repoIcon: null }),
    repo('chosen', { repoIcon: { type: 'emoji', emoji: '🦊' } })
  ]
  const written: string[] = []
  const changed = vi.fn()
  await enrichMissingRepoIcons(
    {
      getRepos: () => repos,
      updateRepo: (target, updates) => {
        written.push(`${target.id}:${updates.repoIcon?.type}`)
        return repos[0]!
      }
    },
    changed
  )
  expect(written).toEqual(['unset:image'])
  expect(changed).toHaveBeenCalledTimes(1)
})
