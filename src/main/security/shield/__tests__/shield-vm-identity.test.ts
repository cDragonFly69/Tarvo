import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it } from 'vitest'
import { ensureShieldAccountProfileDir } from '../shield-account-isolation'
import { ensureVmIdentity } from '../vm/shield-vm-identity'

it('persists one identity across concurrent launches and separates account keys', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shield-'))
  try {
    const a = await ensureShieldAccountProfileDir(root, 'codex', 'a/b')
    const b = await ensureShieldAccountProfileDir(root, 'codex', 'a_b')
    const [first, second, other] = await Promise.all([
      ensureVmIdentity(a),
      ensureVmIdentity(a),
      ensureVmIdentity(b)
    ])
    expect(first).toEqual(second)
    expect(await ensureVmIdentity(a)).toEqual(first)
    expect(first.hostname).toMatch(/^dev-[a-z0-9]{6}$/)
    expect(first.machineId).toMatch(/^[0-9a-f]{32}$/)
    expect(other.machineId).not.toBe(first.machineId)
    expect(other.hostname).not.toBe(first.hostname)
    expect(await readFile(join(a, 'machine-id'), 'utf8')).toBe(`${first.machineId}\n`)
    expect(JSON.stringify(first)).not.toContain('/Users/')
  } finally {
    await rm(root, { recursive: true })
  }
})
