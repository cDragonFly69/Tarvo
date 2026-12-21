// Adapted from stablyai/orca f871d5f, native-credential-slot.ts (LICENSE.orca).
import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { AntigravityCredentialBackend } from './native-account-service'
import { parseAntigravityNativeCredential } from './native-credential-codec'

export type CredentialSlot = 'legacy' | 'unified'
export const AGY_FILE_SESSION_FLAG = 'antigravity-oauth-token-unified-session'

export function agyTokenFile(slot: CredentialSlot): string {
  return slot === 'unified' ? 'antigravity-oauth-token-unified' : 'antigravity-oauth-token'
}

export function agyKeychainTarget(slot: CredentialSlot) {
  return { service: 'gemini', account: slot === 'unified' ? 'antigravity-unified' : 'antigravity' }
}

export function agyLoginSlots(home: string, fileOnly: boolean, env = process.env) {
  const flag = fileOnly
    ? join(home, '.gemini', 'antigravity-cli', AGY_FILE_SESSION_FLAG)
    : join(home, '.gemini', 'antigravity-unified-session')
  const enabled = ['', '1', 'true', 'on'].includes(
    (env.AGY_UNIFIED_LOGIN ?? '').trim().toLowerCase()
  )
  async function active(): Promise<CredentialSlot> {
    if (!enabled) {
      return 'legacy'
    }
    try {
      await stat(flag)
      return 'unified'
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return 'legacy'
      }
      throw new Error('Cannot determine which Antigravity login is active.')
    }
  }
  async function publish(slot: CredentialSlot) {
    if (slot === 'legacy') {
      await rm(flag, { force: true })
      return
    }
    await mkdir(dirname(flag), { recursive: true, mode: 0o700 })
    const temp = `${flag}.${randomUUID()}.tmp`
    await writeFile(temp, '', { mode: 0o600, flag: 'wx' })
    try {
      await rename(temp, flag)
    } catch (error) {
      await unlink(temp)
      throw error
    }
  }
  return { active, enabled, publish }
}

export function slottedCredentials(
  slots: ReturnType<typeof agyLoginSlots>,
  stores: Record<CredentialSlot, AntigravityCredentialBackend>
): AntigravityCredentialBackend {
  const conflict = 'The native Antigravity login changed. Refresh accounts before retrying.'
  async function read() {
    const slot = await slots.active()
    const credential = await stores[slot].read()
    if (
      (await slots.active()) !== slot ||
      (credential && Boolean(credential.unified) !== (slot === 'unified'))
    ) {
      throw new Error(conflict)
    }
    return credential
  }
  return {
    read,
    async write(contents, expected) {
      const target = parseAntigravityNativeCredential(contents).unified ? 'unified' : 'legacy'
      if (target === 'unified' && !slots.enabled) {
        throw new Error('AGY_UNIFIED_LOGIN disables unified Google login on this host.')
      }
      const source = await slots.active()
      const destination = stores[target]
      if (source === target) {
        await destination.write(contents, expected)
      } else {
        const previous = (await destination.read())?.contents ?? null
        const verifySource = async () => {
          if (
            (await slots.active()) !== source ||
            ((await read())?.contents ?? null) !== expected
          ) {
            throw new Error(conflict)
          }
        }
        await verifySource()
        if (previous !== contents) {
          await destination.write(contents, previous)
        }
        await verifySource()
        if ((await destination.read())?.contents !== contents) {
          throw new Error(conflict)
        }
        await slots.publish(target)
      }
      if ((await read())?.contents !== contents) {
        throw new Error(conflict)
      }
    }
  }
}
