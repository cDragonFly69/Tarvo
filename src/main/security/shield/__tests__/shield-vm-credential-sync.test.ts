import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { syncShieldVmCredentials } from '../vm/shield-vm-credential-sync'

describe('shield vm credential sync', () => {
  it('copies only the active antigravity login into the isolation profile', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cred-sync-'))
    const host = join(root, 'host')
    const profile = join(root, 'profile')
    await mkdir(join(host, '.gemini', 'antigravity-cli'), { recursive: true })
    await writeFile(
      join(host, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'),
      '{"token":"t"}'
    )
    await writeFile(
      join(host, '.gemini', 'antigravity-cli', 'settings.json'),
      '{"model":{"name":"m"}}'
    )
    await writeFile(join(host, '.gemini', 'settings.json'), '{"security":{}}')
    // Unrelated host data must not be copied
    await writeFile(join(host, '.gemini', 'other-account.json'), 'secret')

    const result = await syncShieldVmCredentials('antigravity', profile, { hostHome: host })
    expect(result.copied.length).toBe(3)
    expect(result.skipped.length).toBe(2)
    const copied = await readFile(
      join(profile, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'),
      'utf8'
    )
    expect(copied).toBe('{"token":"t"}')
    const settings = await readFile(
      join(profile, '.gemini', 'antigravity-cli', 'settings.json'),
      'utf8'
    )
    expect(settings).toContain('model')
    await expect(readFile(join(profile, '.gemini', 'other-account.json'), 'utf8')).rejects.toThrow()
  })

  it('copies codex auth.json and claude credentials file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cred-sync-'))
    const host = join(root, 'host')
    await mkdir(join(host, '.codex'), { recursive: true })
    await writeFile(join(host, '.codex', 'auth.json'), '{"codex":1}')
    await writeFile(join(host, '.codex', 'config.toml'), 'model="x"')
    const codexProfile = join(root, 'codex-profile')
    const codex = await syncShieldVmCredentials('codex', codexProfile, { hostHome: host })
    expect(codex.copied).toContain(join(codexProfile, 'auth.json'))
    expect(await readFile(join(codexProfile, 'auth.json'), 'utf8')).toBe('{"codex":1}')

    await mkdir(join(host, '.claude'), { recursive: true })
    await writeFile(join(host, '.claude', '.credentials.json'), '{"claudeAiOauth":{}}')
    const claudeProfile = join(root, 'claude-profile')
    const claude = await syncShieldVmCredentials('claude', claudeProfile, { hostHome: host })
    expect(claude.copied).toContain(join(claudeProfile, '.credentials.json'))
  })
})
