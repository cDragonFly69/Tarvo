import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  for (const path of temporaryRoots.splice(0)) rmSync(path, { recursive: true, force: true })
})

describe('Tavro local issue command storage', () => {
  it('reads the legacy local path and moves it before a Tavro write', async () => {
    const repo = createRepo()
    const legacyPath = join(repo, '.orca', 'issue-command')
    const currentPath = join(repo, '.tavro', 'issue-command')
    mkdirSync(join(repo, '.orca'))
    writeFileSync(legacyPath, 'tavro issue show "$1"\n')

    expect(readIssueCommand(repo).localFilePath).toBe(legacyPath)
    expect(readIssueCommand(repo).localContent).toBe('tavro issue show "$1"')

    await writeIssueCommand(repo, 'tavro issue view "$1"')

    expect(existsSync(legacyPath)).toBe(false)
    expect(readFileSync(currentPath, 'utf8')).toBe('tavro issue view "$1"\n')
  })

  it('refuses divergent current and legacy local commands instead of hiding either', () => {
    const repo = createRepo()
    mkdirSync(join(repo, '.orca'))
    mkdirSync(join(repo, '.tavro'))
    writeFileSync(join(repo, '.orca', 'issue-command'), 'old command\n')
    writeFileSync(join(repo, '.tavro', 'issue-command'), 'new command\n')

    expect(() => readIssueCommand(repo)).toThrow('exist with different contents')
  })
})
