import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { AntigravityAccountService } from './native-account-service'
import { credential, harness } from './native-account-test-fixtures'
import { agyLoginSlots, slottedCredentials } from './native-credential-slot'

it('keeps publishing the legacy slot idempotent without a session flag', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agy-slots-'))
  try {
    const slots = agyLoginSlots(home, false, { AGY_UNIFIED_LOGIN: '1' })
    await expect(slots.publish('legacy')).resolves.toBeUndefined()
    await expect(slots.publish('legacy')).resolves.toBeUndefined()
    expect(await slots.active()).toBe('legacy')
    await slots.publish('unified')
    expect(await slots.active()).toBe('unified')
    await slots.publish('legacy')
    expect(await slots.active()).toBe('legacy')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

it('saves a new unified login instead of the stale keychain account and switches both ways', async () => {
  const home = await mkdtemp(join(tmpdir(), 'agy-slots-'))
  try {
    const slots = agyLoginSlots(home, false, {})
    const legacy = harness(credential('a'))
    const unified = harness(JSON.stringify({ ...JSON.parse(credential('b', 2)), unified: true }))
    const backend = slottedCredentials(slots, { legacy: legacy.backend, unified: unified.backend })
    const service = new AntigravityAccountService(legacy.store, backend)
    const first = await service.addCurrentAccount({ select: true })
    await slots.publish('unified')
    const added = await service.addCurrentAccount({ select: true })
    expect(added.accounts).toHaveLength(2)
    expect(added.currentAccount?.email).toBe('b@example.invalid')
    await service.selectAccount(first.accounts[0].id)
    expect(await slots.active()).toBe('legacy')
    if (!added.activeAccountId) {
      throw new Error('New login was not selected')
    }
    await service.selectAccount(added.activeAccountId)
    expect(await slots.active()).toBe('unified')
    unified.setNative(null)
    expect(await backend.read()).toBeNull()
    expect(legacy.getNative()).toBe(credential('a'))
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
