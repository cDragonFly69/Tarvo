import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanClaudeResidue, inspectClaudeResidue } from '../claude-residue-cleaner'

const tempDirs: string[] = []

function makeTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tavro-claude-residue-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('claude-residue-cleaner', () => {
  it('inspects telemetry dirs and identity fields without leaking secret values', async () => {
    const userHome = makeTempHome()
    const claudeDir = join(userHome, '.claude')
    mkdirSync(join(claudeDir, 'telemetry'), { recursive: true })
    mkdirSync(join(claudeDir, 'statsig'), { recursive: true })
    writeFileSync(join(claudeDir, 'telemetry', 'trace.log'), 'hello-telemetry')
    writeFileSync(join(claudeDir, 'statsig', 'cache.json'), '{"g":1}')

    const secretToken = 'sk-ant-secret-token-never-return'
    writeFileSync(
      join(userHome, '.claude.json'),
      JSON.stringify(
        {
          theme: 'dark',
          hasCompletedOnboarding: true,
          oauthAccount: { emailAddress: 'secret@example.com', token: secretToken },
          userID: 'uid-secret-123',
          anonymousId: 'anon-secret-456',
          cachedStatsigGates: { expA: true }
        },
        null,
        2
      )
    )

    const result = await inspectClaudeResidue({ userHome, now: () => 1700000000000 })
    expect(result.itemCount).toBe(6)
    expect(result.totalSizeBytes).toBeGreaterThan(0)
    expect(result.items.map((item) => item.id)).toEqual([
      'dir:telemetry',
      'dir:statsig',
      'field:oauthAccount',
      'field:userID',
      'field:anonymousId',
      'field:cachedStatsigGates'
    ])

    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain(secretToken)
    expect(serialized).not.toContain('secret@example.com')
    expect(serialized).not.toContain('uid-secret-123')
    expect(serialized).not.toContain('anon-secret-456')
    for (const item of result.items) {
      expect(item.description).not.toMatch(/Statsig|OAuthAccount|Watchdog|Socket/i)
    }
  })

  it('backs up targets before cleaning and preserves unrelated .claude.json settings', async () => {
    const userHome = makeTempHome()
    const claudeDir = join(userHome, '.claude')
    mkdirSync(join(claudeDir, 'telemetry'), { recursive: true })
    mkdirSync(join(claudeDir, 'statsig'), { recursive: true })
    writeFileSync(join(claudeDir, 'telemetry', 'events.jsonl'), '{"a":1}\n')
    writeFileSync(join(claudeDir, 'statsig', 'store.json'), '{"b":2}\n')

    const claudeJsonPath = join(userHome, '.claude.json')
    writeFileSync(
      claudeJsonPath,
      JSON.stringify(
        {
          theme: 'dark',
          editorMode: 'vim',
          hasCompletedOnboarding: true,
          projects: { '/repo/a': { hasTrustDialogAccepted: true } },
          oauthAccount: { emailAddress: 'user@example.com' },
          userID: 'u-1',
          anonymousId: 'a-1',
          cachedStatsigGates: { flag: true }
        },
        null,
        2
      )
    )

    const cleaned = await cleanClaudeResidue({
      userHome,
      now: () => new Date('2026-12-27T02:15:30.123Z').getTime()
    })

    expect(cleaned.cleanedCount).toBe(6)
    expect(cleaned.backupPath).toBeTruthy()
    expect(cleaned.backupPath?.startsWith(join(claudeDir, 'tavro-backup-'))).toBe(true)

    // Backup contains original directories and original .claude.json
    expect(existsSync(join(cleaned.backupPath!, 'telemetry', 'events.jsonl'))).toBe(true)
    expect(existsSync(join(cleaned.backupPath!, 'statsig', 'store.json'))).toBe(true)
    const backedUpConfig = JSON.parse(
      readFileSync(join(cleaned.backupPath!, '.claude.json'), 'utf8')
    ) as Record<string, unknown>
    expect(backedUpConfig.userID).toBe('u-1')

    // Original telemetry/statsig dirs removed
    expect(existsSync(join(claudeDir, 'telemetry'))).toBe(false)
    expect(existsSync(join(claudeDir, 'statsig'))).toBe(false)

    // Original .claude.json stripped only identity fields and kept normal preferences
    const remainingConfig = JSON.parse(readFileSync(claudeJsonPath, 'utf8')) as Record<
      string,
      unknown
    >
    expect(remainingConfig).toEqual({
      theme: 'dark',
      editorMode: 'vim',
      hasCompletedOnboarding: true,
      projects: { '/repo/a': { hasTrustDialogAccepted: true } }
    })

    // Second inspection reports clean
    const after = await inspectClaudeResidue({ userHome })
    expect(after.itemCount).toBe(0)
    expect(after.totalSizeBytes).toBe(0)
  })

  it('returns zero cleaned items and null backupPath when machine is already clean', async () => {
    const userHome = makeTempHome()
    mkdirSync(join(userHome, '.claude'), { recursive: true })
    writeFileSync(join(userHome, '.claude.json'), JSON.stringify({ theme: 'light' }))

    const cleaned = await cleanClaudeResidue({ userHome })
    expect(cleaned.cleanedCount).toBe(0)
    expect(cleaned.backupPath).toBeNull()
    expect(cleaned.cleanedItems).toEqual([])
  })
})
