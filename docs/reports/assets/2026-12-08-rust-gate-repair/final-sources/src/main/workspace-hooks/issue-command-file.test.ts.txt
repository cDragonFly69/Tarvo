import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readIssueCommand, writeIssueCommand } from './issue-command-file'

const temporaryRoots: string[] = []

function createRepo(): string {
  const path = mkdtempSync(join(tmpdir(), 'tavro-issue-command-'))
  temporaryRoots.push(path)
  return path
}

afterEach(() => {
  for (const path of temporaryRoots.splice(0)) {
    rmSync(path, { recursive: true, force: true })
  }
})

describe('Tavro local issue command storage', () => {
  it('reads the legacy local path and moves it before a Tavro write', async () => {
    const repo = createRepo()
    const legacyPath = join(repo, '.orca', 'issue-command')
    const currentPath = join(repo, '.tavro', 'issue-command')
    mkdirSync(join(repo, '.orca'))
    writeFileSync(legacyPath, 'tavro issue show "$1"\n')

    const command = await readIssueCommand(repo)
    expect(command.localFilePath).toBe(legacyPath)
    expect(command.localContent).toBe('tavro issue show "$1"')

    await writeIssueCommand(repo, 'tavro issue view "$1"')

    expect(existsSync(legacyPath)).toBe(false)
    expect(readFileSync(currentPath, 'utf8')).toBe('tavro issue view "$1"\n')
  })

  it('refuses divergent current and legacy local commands instead of hiding either', async () => {
    const repo = createRepo()
    mkdirSync(join(repo, '.orca'))
    mkdirSync(join(repo, '.tavro'))
    writeFileSync(join(repo, '.orca', 'issue-command'), 'old command\n')
    writeFileSync(join(repo, '.tavro', 'issue-command'), 'new command\n')

    await expect(readIssueCommand(repo)).rejects.toThrow('exist with different contents')
  })

  it('serializes migration, reads, writes and clearing for the same repository', async () => {
    const repo = createRepo()
    mkdirSync(join(repo, '.orca'))
    writeFileSync(join(repo, '.orca', 'issue-command'), 'legacy command\n')
    const firstWrite = writeIssueCommand(repo, 'first command')
    const firstRead = readIssueCommand(repo)
    const secondWrite = writeIssueCommand(repo, 'second command')
    const secondRead = readIssueCommand(repo)
    const clear = writeIssueCommand(repo, '')
    const clearedRead = readIssueCommand(repo)
    await Promise.all([firstWrite, secondWrite, clear])
    expect((await firstRead).localContent).toBe('first command')
    expect((await secondRead).localContent).toBe('second command')
    expect((await clearedRead).localContent).toBeNull()
    expect(existsSync(join(repo, '.orca', 'issue-command'))).toBe(false)
    expect(existsSync(join(repo, '.tavro', 'issue-command'))).toBe(false)
    expect(readFileSync(join(repo, '.gitignore'), 'utf8')).toBe('.tavro\n')
  })

  it('preserves a tracked legacy command when migration is refused', async () => {
    const repo = createRepo()
    mkdirSync(join(repo, '.orca'))
    const legacyPath = join(repo, '.orca', 'issue-command')
    writeFileSync(legacyPath, 'tracked command\n')
    execFileSync('git', ['init', '--quiet'], { cwd: repo })
    execFileSync('git', ['add', '.orca/issue-command'], { cwd: repo })
    await expect(writeIssueCommand(repo, 'replacement')).rejects.toThrow('Refusing to move tracked')
    expect(readFileSync(legacyPath, 'utf8')).toBe('tracked command\n')
    expect(existsSync(join(repo, '.tavro', 'issue-command'))).toBe(false)
  })
})
