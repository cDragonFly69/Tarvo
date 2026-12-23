import { lstat, mkdtemp, mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { claudeKeychainService } from '../../../claude-accounts/runtime-auth/keychain'

const keychainRead = vi.hoisted(() =>
  vi.fn<(service: string, account: string) => Promise<string | null>>(async () => null)
)
vi.mock('../../../macos-keychain/generic-password', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readKeychainPassword: keychainRead
}))

const { syncShieldVmCredentials } = await import('../vm/shield-vm-credential-sync')

const originalPlatform = process.platform
function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
}

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true })
  keychainRead.mockReset()
  keychainRead.mockResolvedValue(null)
})

describe('shield vm credential sync', () => {
  it('copies only the active antigravity login into the isolation profile', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cred-sync-'))
    const host = join(root, 'host')
    const profile = join(root, 'profile')
    await mkdir(profile, { recursive: true })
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
    await mkdir(codexProfile, { recursive: true })
    const codex = await syncShieldVmCredentials('codex', codexProfile, { hostHome: host })
    expect(codex.copied).toContain(join(codexProfile, 'auth.json'))
    expect(await readFile(join(codexProfile, 'auth.json'), 'utf8')).toBe('{"codex":1}')

    await mkdir(join(host, '.claude'), { recursive: true })
    await writeFile(join(host, '.claude', '.credentials.json'), '{"claudeAiOauth":{}}')
    const claudeProfile = join(root, 'claude-profile')
    await mkdir(claudeProfile, { recursive: true })
    const claude = await syncShieldVmCredentials('claude', claudeProfile, { hostHome: host })
    expect(claude.copied).toContain(join(claudeProfile, '.credentials.json'))
  })

  it('refuses to read a symlinked source credential', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cred-sync-symlink-'))
    const host = join(root, 'host')
    const profile = join(root, 'profile')
    const hostSecret = join(root, 'host-secret.txt')
    await mkdir(join(host, '.claude'), { recursive: true })
    await mkdir(profile, { recursive: true })
    await writeFile(hostSecret, 'TOP-SECRET')
    await symlink(hostSecret, join(host, '.claude', '.credentials.json'))

    const result = await syncShieldVmCredentials('claude', profile, { hostHome: host })
    expect(result.copied).not.toContain(join(profile, '.credentials.json'))
    await expect(readFile(join(profile, '.credentials.json'), 'utf8')).rejects.toThrow()
    expect(await readFile(hostSecret, 'utf8')).toBe('TOP-SECRET')
  })

  it('refuses to overwrite a symlink planted at the profile target', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cred-sync-target-'))
    const host = join(root, 'host')
    const profile = join(root, 'profile')
    const hostSecret = join(root, 'host-secret.txt')
    await mkdir(join(host, '.claude'), { recursive: true })
    await writeFile(join(host, '.claude', '.credentials.json'), '{"claudeAiOauth":{}}')
    await mkdir(profile, { recursive: true })
    await writeFile(hostSecret, 'TOP-SECRET')
    await symlink(hostSecret, join(profile, '.credentials.json'))

    const result = await syncShieldVmCredentials('claude', profile, { hostHome: host })
    expect(result.copied).not.toContain(join(profile, '.credentials.json'))
    expect(result.skipped).toContain(join(profile, '.credentials.json'))
    expect(await readFile(hostSecret, 'utf8')).toBe('TOP-SECRET')
  })

  it('refuses to write through a symlinked parent directory inside the profile', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cred-sync-parent-'))
    const host = join(root, 'host')
    const profile = join(root, 'profile')
    const outside = join(root, 'outside')
    await mkdir(join(host, '.gemini', 'antigravity-cli'), { recursive: true })
    await writeFile(join(host, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'), 'TOKEN')
    await mkdir(profile, { recursive: true })
    await mkdir(outside, { recursive: true })
    await symlink(outside, join(profile, '.gemini'))

    const result = await syncShieldVmCredentials('antigravity', profile, { hostHome: host })
    expect(result.copied).toEqual([])
    expect(result.skipped).toContain(
      join(profile, '.gemini', 'antigravity-cli', 'antigravity-oauth-token')
    )
    await expect(
      readFile(join(outside, 'antigravity-cli', 'antigravity-oauth-token'), 'utf8')
    ).rejects.toThrow()
    await expect(lstat(join(outside, 'antigravity-cli'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readdir(outside)).toEqual([])
  })

  it('keeps managed claude accounts on their own Keychain entry and never falls back to system default', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cred-sync-keychain-'))
    const host = join(root, 'host')
    const profile = join(root, 'profile')
    const managed = join(root, 'managed-claude')
    await mkdir(managed, { recursive: true })
    await mkdir(profile, { recursive: true })
    setPlatform('darwin')
    keychainRead.mockImplementation(async (service) =>
      service === claudeKeychainService() ? 'SYSTEM-DEFAULT' : null
    )

    const result = await syncShieldVmCredentials('claude', profile, {
      hostHome: host,
      sourceHome: managed
    })
    expect(result.copied).not.toContain(join(profile, '.credentials.json'))
    expect(
      keychainRead.mock.calls.every(([service]) => service !== 'Claude Code-credentials')
    ).toBe(true)
    await expect(readFile(join(profile, '.credentials.json'), 'utf8')).rejects.toThrow()
  })

  it('reads only the config-scoped Keychain entry for a managed claude account', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cred-sync-keychain-'))
    const host = join(root, 'host')
    const profile = join(root, 'profile')
    const managed = join(root, 'managed-claude')
    await mkdir(managed, { recursive: true })
    await mkdir(profile, { recursive: true })
    setPlatform('darwin')
    keychainRead.mockImplementation(async (service) =>
      service === claudeKeychainService(managed) ? 'SCOPED' : 'OTHER'
    )

    const result = await syncShieldVmCredentials('claude', profile, {
      hostHome: host,
      sourceHome: managed
    })
    expect(result.copied).toContain(join(profile, '.credentials.json'))
    expect(await readFile(join(profile, '.credentials.json'), 'utf8')).toBe('SCOPED')
    expect(keychainRead.mock.calls.some(([service]) => service === 'Claude Code-credentials')).toBe(
      false
    )
  })
})
