import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { getTavroYamlPath } from './tavro-yaml-path'

const temporaryRoots: string[] = []

function createRepo(): string {
  const path = mkdtempSync(join(tmpdir(), 'tavro-yaml-path-'))
  temporaryRoots.push(path)
  return path
}

afterEach(() => {
  for (const path of temporaryRoots.splice(0)) rmSync(path, { recursive: true, force: true })
})

describe('getTavroYamlPath', () => {
  it('prefers the Tavro filename and still reads the legacy filename', () => {
    const repo = createRepo()
    writeFileSync(join(repo, 'orca.yaml'), 'scripts: {}\n')
    expect(getTavroYamlPath(repo)).toBe(join(repo, 'orca.yaml'))

    writeFileSync(join(repo, 'tavro.yaml'), 'scripts: {}\n')
    expect(getTavroYamlPath(repo)).toBe(join(repo, 'tavro.yaml'))
  })

  it('rejects different current and legacy project setup files', () => {
    const repo = createRepo()
    writeFileSync(join(repo, 'orca.yaml'), 'scripts: {}\n')
    writeFileSync(join(repo, 'tavro.yaml'), 'environmentRecipes: []\n')

    expect(() => getTavroYamlPath(repo)).toThrow('exist with different contents')
  })

  it('uses the Tavro file when both names contain identical data', () => {
    const repo = createRepo()
    const contents = 'scripts: {}\n'
    writeFileSync(join(repo, 'orca.yaml'), contents)
    writeFileSync(join(repo, 'tavro.yaml'), contents)

    expect(getTavroYamlPath(repo)).toBe(join(repo, 'tavro.yaml'))
  })
})
