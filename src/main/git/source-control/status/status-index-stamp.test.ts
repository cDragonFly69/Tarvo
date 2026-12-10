import { execFile } from 'node:child_process'
import { mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it, vi } from 'vitest'
import { settledNumstatCache } from '../git-read-cache-invalidation'
import { getStatus } from './status-read'

const exec = promisify(execFile)

it('does not reuse staged line counts across same-size Git indexes with the same mtime', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'tavro-status-index-stamp-'))
  const file = join(cwd, 'tracked.txt')
  const index = join(cwd, '.git', 'index')
  const oldMtime = new Date('2010-01-01T00:00:00Z')
  const git = (...args: string[]) => exec('git', args, { cwd })
  const read = () => getStatus(cwd, { includeIgnored: true })
  const stage = async (text: string) => {
    await writeFile(file, text)
    await git('add', '--', 'tracked.txt')
    await utimes(index, oldMtime, oldMtime)
    return stat(index)
  }

  try {
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(cwd, 'absent-global-config'))
    vi.stubEnv('GIT_ALLOW_PROTOCOL', 'none')
    vi.stubEnv('TAVRO_GIT_STATUS_NUMSTAT_REUSE', '1')
    await git('init', '-q', '--template=', '-b', 'main')
    await git('config', 'user.name', 'Fixture')
    await git('config', 'user.email', 'fixture@example.invalid')
    await git('config', 'index.version', '2')
    await git('config', 'commit.gpgsign', 'false')
    await writeFile(file, 'aaa\nbbb\n')
    await git('add', '--', 'tracked.txt')
    await git('commit', '-qm', 'base')

    const before = await stage('xxx\nbbb\n')
    // Advance only this read owner's test clock, never the machine clock.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(before.ctimeMs + 4_000)
    const seed = await read()
    expect(seed.entries).toMatchObject([
      { path: 'tracked.txt', area: 'staged', added: 1, removed: 1 }
    ])
    const seeded = settledNumstatCache.stats()
    await read()
    expect(settledNumstatCache.stats().hits).toBe(seeded.hits + 1)

    const after = await stage('xxx\nyyy\n')
    expect(after.size).toBe(before.size)
    expect(after.mtimeMs).toBe(before.mtimeMs)
    expect([after.ino, after.ctimeMs]).not.toEqual([before.ino, before.ctimeMs])

    clock.mockReturnValue(after.ctimeMs + 1_999)
    const rapid = await read()
    expect(rapid.entries).toMatchObject([
      { path: 'tracked.txt', area: 'staged', added: 2, removed: 2 }
    ])
    expect(settledNumstatCache.stats().racyWrites).toBe(seeded.racyWrites + 1)
    expect(settledNumstatCache.stats().stores).toBe(seeded.stores)

    clock.mockReturnValue(after.ctimeMs + 2_000)
    const settled = await read()
    expect(settled.entries).toEqual(rapid.entries)
    expect(settledNumstatCache.stats().stores).toBe(seeded.stores + 1)
    const beforeHit = settledNumstatCache.stats()
    await read()
    expect(settledNumstatCache.stats().hits).toBe(beforeHit.hits + 1)
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    await rm(cwd, { recursive: true, force: true })
  }
})
