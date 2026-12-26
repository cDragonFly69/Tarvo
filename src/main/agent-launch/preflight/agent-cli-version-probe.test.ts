import { mkdtempSync, rmSync, writeFileSync, chmodSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { clearAgentCliVersionCacheForTests, readAgentCliVersion } from './agent-cli-version-probe'

const createdDirs: string[] = []

afterEach(() => {
  clearAgentCliVersionCacheForTests()
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('readAgentCliVersion stat-validated cache', () => {
  it('caches version by binary mtime+size and invalidates immediately when the binary changes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tavro-cli-version-'))
    createdDirs.push(dir)
    const binPath = join(dir, 'fake-cli.sh')
    const counterPath = join(dir, 'count.txt')

    const writeBin = (version: string) => {
      writeFileSync(binPath, `#!/bin/sh\necho x >> "${counterPath}"\necho "${version}"\n`, 'utf8')
      chmodSync(binPath, 0o755)
    }

    writeBin('1.6.4')
    const first = await readAgentCliVersion({ program: binPath, cwd: dir, env: process.env })
    expect(first).toEqual({ version: '1.6.4' })

    const second = await readAgentCliVersion({ program: binPath, cwd: dir, env: process.env })
    expect(second).toEqual({ version: '1.6.4' })

    const countBeforeUpgrade = (await import('node:fs'))
      .readFileSync(counterPath, 'utf8')
      .trim()
      .split('\n')
    expect(countBeforeUpgrade).toHaveLength(1)

    // Upgrade binary on disk with different size + mtime -> cache must invalidate immediately.
    writeBin('1.7.0-beta.1')
    const future = new Date(Date.now() + 5_000)
    utimesSync(binPath, future, future)

    const third = await readAgentCliVersion({ program: binPath, cwd: dir, env: process.env })
    expect(third).toEqual({ version: '1.7.0-beta.1' })
  })
})
