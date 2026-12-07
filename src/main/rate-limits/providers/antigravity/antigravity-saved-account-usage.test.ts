import { access, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { ProcessResult } from '@tavro/process-host/process-spec'
import {
  credential,
  harness,
  refreshedWithoutIdToken
} from '../../../antigravity/native-account-test-fixtures'
import { fetchSavedAntigravityAccountUsage } from './antigravity-saved-account-usage'

const success = (stdout: string): ProcessResult => ({
  code: 0,
  signal: null,
  timedOut: false,
  stdout,
  stderr: ''
})
const quota = JSON.stringify({
  status: 'SUCCESS',
  command: {
    name: 'usage',
    data: {
      groups: [{ name: 'Gemini', buckets: [{ id: '5h', window: '5h', remaining_fraction: 0.25 }] }]
    }
  }
})

async function savedAccounts() {
  const h = harness(credential('a', 1))
  const first = await h.service.addCurrentAccount({ select: true })
  h.setNative(credential('b', 2))
  const second = await h.service.addCurrentAccount()
  const inactiveId = second.accounts.find((account) => account.subject === 'b')!.id
  await h.service.selectAccount(first.selectedAccountId!)
  return { ...h, inactiveId, activeId: first.selectedAccountId! }
}

it('isolates saved credentials and persists only that account’s refreshed grant, then removes plaintext', async () => {
  const h = await savedAccounts()
  const native = h.getNative()
  let directory = ''
  const refreshed = refreshedWithoutIdToken(3, 'refresh-2')
  const result = await fetchSavedAntigravityAccountUsage(h.service, h.inactiveId, {
    launch: {
      command: process.execPath,
      authConfigured: true,
      env: {
        AGY_ACCOUNT: 'other',
        GEMINI_API_KEY: 'other',
        AGY_ADC_AUTH: '1',
        HTTPS_PROXY: 'proxy'
      },
      envToDelete: ['AGY_CLI_FORCE_FILE_TOKEN_STORAGE']
    },
    signal: new AbortController().signal,
    resolveCwd: () => process.cwd(),
    runCommand: async (spec) => {
      if (spec.args?.includes('--version')) {
        return success('1.5.24')
      }
      directory = spec.args![spec.args!.indexOf('--gemini_dir') + 1]
      expect(spec.env).toMatchObject({
        AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1',
        HTTPS_PROXY: 'proxy'
      })
      expect(spec.env).not.toHaveProperty('AGY_ACCOUNT')
      expect(spec.env).not.toHaveProperty('AGY_ADC_AUTH')
      expect(spec.env).not.toHaveProperty('GEMINI_API_KEY')
      const path = join(directory, 'antigravity-cli', 'antigravity-oauth-token')
      expect(await readFile(path, 'utf8')).toBe(credential('b', 2))
      if (process.platform !== 'win32') {
        expect((await stat(path)).mode & 0o777).toBe(0o600)
        expect((await stat(directory)).mode & 0o777).toBe(0o700)
      }
      await writeFile(path, refreshed, { mode: 0o600 })
      return success(quota)
    }
  })
  expect(result).toMatchObject({ status: 'ok', buckets: [{ usedPercent: 75 }] })
  expect(h.getNative()).toBe(native)
  expect(h.getVault().selectedAccountId).toBe(h.activeId)
  expect(h.getVault().accounts.find((entry) => entry.id === h.inactiveId)?.credentials).toBe(
    refreshed
  )
  await expect(access(directory)).rejects.toMatchObject({ code: 'ENOENT' })
})

it.each(['cancel', 'remove', 'switch', 'foreign-grant'] as const)(
  'rejects %s during isolated refresh without restoring a login or deleted snapshot',
  async (action) => {
    const h = await savedAccounts()
    const controller = new AbortController()
    let directory = ''
    const work = fetchSavedAntigravityAccountUsage(h.service, h.inactiveId, {
      launch: { command: process.execPath, env: {}, authConfigured: true },
      signal: controller.signal,
      resolveCwd: () => process.cwd(),
      runCommand: async (spec) => {
        if (spec.args?.includes('--version')) {
          return success('1.5.24')
        }
        directory = spec.args![spec.args!.indexOf('--gemini_dir') + 1]
        if (action === 'cancel') {
          controller.abort()
        }
        if (action === 'remove') {
          await h.service.removeAccount(h.inactiveId)
        }
        if (action === 'switch') {
          await h.service.selectAccount(h.inactiveId)
        }
        await writeFile(
          join(directory, 'antigravity-cli', 'antigravity-oauth-token'),
          action === 'foreign-grant' ? credential('c', 4) : refreshedWithoutIdToken(3, 'refresh-2'),
          { mode: 0o600 }
        )
        return success(quota)
      }
    })
    await expect(work).rejects.toThrow()
    expect(h.getNative()).toBe(action === 'switch' ? credential('b', 2) : credential('a', 1))
    expect(h.getVault().accounts.find((entry) => entry.id === h.inactiveId)?.credentials).toBe(
      action === 'remove' ? undefined : credential('b', 2)
    )
    await expect(access(directory)).rejects.toMatchObject({ code: 'ENOENT' })
  }
)

it('refuses an older CLI before it can read the shared login instead of the saved account', async () => {
  const h = await savedAccounts()
  const result = await fetchSavedAntigravityAccountUsage(h.service, h.inactiveId, {
    launch: { command: process.execPath, env: {}, authConfigured: true },
    signal: new AbortController().signal,
    resolveCwd: () => process.cwd(),
    runCommand: async (spec) => {
      if (!spec.args?.includes('--version')) {
        throw new Error('An unverified isolated account was launched')
      }
      return success('1.5.23')
    }
  })
  expect(result).toMatchObject({
    status: 'unavailable',
    usageMetadata: { failureKind: 'usage-unavailable' }
  })
  expect(h.getNative()).toBe(credential('a', 1))
})
