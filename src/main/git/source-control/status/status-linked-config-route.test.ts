import { mkdir, mkdtemp, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { readStatusPorcelain } from './status-porcelain-stream'

type BufferedConfigOptions = { cwd?: string }
type StreamStatusOptions = { cwd?: string; onStdout: (chunk: string) => boolean }

const ports = vi.hoisted(() => ({
  config:
    vi.fn<
      (
        args: string[],
        options: BufferedConfigOptions
      ) => Promise<{ stdout: string; stderr: string }>
    >(),
  status:
    vi.fn<(args: string[], options: StreamStatusOptions) => Promise<{ stoppedEarly: boolean }>>()
}))

vi.mock('../../command-runner/git-exec-file', () => ({ gitExecFileAsync: ports.config }))
vi.mock('../../command-runner/git-stream-stdout', () => ({ gitStreamStdout: ports.status }))

it.each([
  { route: 'stable', check: 'keeps a fast status read when the metadata route is stable' },
  { route: 'gitdir', check: 'does not omit the untracked row after the linked gitdir changes' },
  {
    route: 'commondir',
    check: 'does not omit the untracked row after the linked commondir changes'
  }
] as const)('$check', async ({ route }) => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-status-linked-config-'))
  const cwd = join(root, 'worktree')
  const marker = join(cwd, '.git')
  const linkedA = join(root, 'linked-a')
  const linkedB = join(root, 'linked-b')
  const commonA = join(root, 'common-a')
  const commonB = join(root, 'common-b')
  const configA = join(commonA, 'config')
  const configB = join(commonB, 'config')
  const oldConfig = '[status]\n  showUntrackedFiles = all\n'
  const newConfig = '[status]\n  showUntrackedFiles = no\n'
  const fixtureEntry = { path: 'untracked-fixture.txt', status: 'untracked', area: 'untracked' }
  const linkedPointer = (dir: string): string => `gitdir: ${dir}\n`
  const wantAll = '--untracked-files=all'
  const sameMtime = new Date('2010-01-01T00:00:00Z')
  try {
    await Promise.all([cwd, linkedA, linkedB, commonA, commonB].map((dir) => mkdir(dir)))
    await Promise.all([
      writeFile(marker, linkedPointer(linkedA)),
      writeFile(join(linkedA, 'commondir'), `${commonA}\n`),
      writeFile(join(linkedB, 'commondir'), `${commonB}\n`),
      writeFile(configA, oldConfig),
      writeFile(configB, newConfig),
      writeFile(join(cwd, fixtureEntry.path), 'synthetic untracked row\n')
    ])
    await Promise.all([
      utimes(marker, sameMtime, sameMtime),
      utimes(join(linkedA, 'commondir'), sameMtime, sameMtime)
    ])
    vi.stubEnv('HOME', root)
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(root, 'synthetic-global-config'))
    vi.stubEnv('GIT_CONFIG_SYSTEM', join(root, 'synthetic-system-config'))
    vi.stubEnv('TAVRO_GIT_STATUS_UNTRACKED_EXPANSION', '1')
    // Advance the fixture clock beyond the existing stat-reuse margin, not the host clock.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000)
    const inspectFixtureConfig = async (actualCwd: string | undefined) => {
      expect(actualCwd).toBe(cwd)
      const gitdirMarker = await readFile(marker, 'utf-8')
      expect([linkedPointer(linkedA), linkedPointer(linkedB)]).toContain(gitdirMarker)
      const gitDir = gitdirMarker === linkedPointer(linkedA) ? linkedA : linkedB
      const commonDir = (await readFile(join(gitDir, 'commondir'), 'utf-8')).trim()
      expect([commonA, commonB]).toContain(commonDir)
      const config = commonDir === commonA ? configA : configB
      const value = config === configA ? 'all' : 'no'
      expect(await readFile(config, 'utf-8')).toBe(config === configA ? oldConfig : newConfig)
      return { config, value }
    }
    ports.config.mockImplementation(async (args, options) => {
      expect(args).toEqual(['config', '--list', '--show-origin', '-z'])
      const { config, value } = await inspectFixtureConfig(options.cwd)
      return { stdout: `file:${config}\0status.showuntrackedfiles\n${value}\0`, stderr: '' }
    })
    ports.status.mockImplementation(async (args, options) => {
      expect(args).toContain('--porcelain=v2')
      const { value } = await inspectFixtureConfig(options.cwd)
      const showPath = args.includes(wantAll) || value === 'all'
      const stoppedEarly = showPath ? options.onStdout(`? ${fixtureEntry.path}\n`) : false
      return { stoppedEarly }
    })

    const before = await readStatusPorcelain(cwd, {}, 0)
    expect(before.error).toBeUndefined()
    expect(before.parser.entries).toEqual([fixtureEntry])
    expect(ports.config).toHaveBeenCalledTimes(1)
    expect(ports.status.mock.calls[0]?.[0]).not.toContain(wantAll)
    if (route !== 'stable') {
      const pointer = route === 'gitdir' ? marker : join(linkedA, 'commondir')
      const target = route === 'gitdir' ? linkedPointer(linkedB) : `${commonB}\n`
      const replacement = `${pointer}.replacement`
      const oldPointer = await stat(pointer)
      await writeFile(replacement, target)
      await utimes(replacement, sameMtime, sameMtime)
      await rename(replacement, pointer)
      const newPointer = await stat(pointer)
      expect(newPointer.mtimeMs).toBe(oldPointer.mtimeMs)
      expect(newPointer.size).toBe(oldPointer.size)
      expect([newPointer.ino, newPointer.ctimeMs]).not.toEqual([oldPointer.ino, oldPointer.ctimeMs])
    }

    const after = await readStatusPorcelain(cwd, {}, 0)
    expect(after.error).toBeUndefined()
    expect(await readFile(configA, 'utf-8')).toBe(oldConfig)
    expect(await readFile(configB, 'utf-8')).toBe(newConfig)
    expect(after.parser.entries).toEqual([fixtureEntry])
    expect(ports.config).toHaveBeenCalledTimes(route === 'stable' ? 1 : 2)
    if (route === 'stable') {
      expect(ports.status.mock.calls[1]?.[0]).not.toContain(wantAll)
    } else {
      expect(ports.status.mock.calls[1]?.[0]).toContain(wantAll)
    }
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.resetAllMocks()
    await rm(root, { recursive: true, force: true })
  }
})
