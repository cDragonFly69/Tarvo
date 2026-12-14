import { execFile } from 'node:child_process'
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it, vi } from 'vitest'
import { getStatus } from './status-read'

const exec = promisify(execFile)

it('counts staged copy edits against their source while keeping the worktree count separate', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'tavro-status-copy-'))
  const source = 'source 文档.txt'
  const copy = 'copied 文档.txt'
  const original = Array.from(
    { length: 48 },
    (_, index) => `fixture candidate line ${index} content\n`
  ).join('')
  const git = (...args: string[]) =>
    exec('git', ['-c', `core.hooksPath=${join(cwd, 'empty-hooks')}`, ...args], { cwd })

  try {
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(cwd, 'empty-config'))
    vi.stubEnv('GIT_ALLOW_PROTOCOL', 'none')
    await git('init', '-q', '--template=', '-b', 'main')
    await git('config', 'status.renames', 'copies')
    await writeFile(join(cwd, source), original)
    await git('add', '--', source)
    await git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-qm',
      'seed',
      '--no-gpg-sign'
    )
    // Git only considers a still-present, modified source as a copy candidate without find-copies-harder.
    await appendFile(join(cwd, source), 'new on source\n')
    await writeFile(join(cwd, copy), `${original}new on copy\n`)
    await git('add', '--', source, copy)
    await appendFile(join(cwd, copy), 'only in worktree\n')

    const { stdout: porcelain } = await git(
      '-c',
      'core.quotePath=false',
      'status',
      '--porcelain=v2'
    )
    expect(porcelain.split('\n')).toContainEqual(
      expect.stringMatching(/^2 CM .* C\d+ copied 文档\.txt\tsource 文档\.txt$/)
    )
    const { stdout: copyNumstat } = await git('diff', '--cached', '--numstat', '-z', '-C')
    expect(copyNumstat).toContain(`1\t0\t\0${source}\0${copy}\0`)

    const copiedStatus = await getStatus(cwd)
    expect(copiedStatus.readError).toBeUndefined()
    expect(copiedStatus.entries).toEqual([
      { area: 'staged', path: copy, oldPath: source, status: 'copied', added: 1, removed: 0 },
      { area: 'unstaged', path: copy, oldPath: source, status: 'modified', added: 1, removed: 0 },
      { area: 'staged', path: source, status: 'modified', added: 1, removed: 0 }
    ])

    // The same bytes are a full addition when Git classifies them as an addition.
    await git('config', 'status.renames', 'false')
    const addedStatus = await getStatus(cwd)
    expect(addedStatus.readError).toBeUndefined()
    expect(
      addedStatus.entries.find((entry) => entry.area === 'staged' && entry.path === copy)
    ).toEqual({
      area: 'staged',
      path: copy,
      status: 'added',
      added: 49,
      removed: 0
    })
  } finally {
    vi.unstubAllEnvs()
    await rm(cwd, { recursive: true, force: true })
  }
})
