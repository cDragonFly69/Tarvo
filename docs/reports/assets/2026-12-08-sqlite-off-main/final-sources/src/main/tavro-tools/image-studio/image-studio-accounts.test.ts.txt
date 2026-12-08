import { expect, test } from 'vitest'
import type { CodexRateLimitAccountsState } from '../../../shared/agent-accounts/managed-account-types'
import { createToolDatabaseFixture } from '../tavro-tool-database.test-fixture'
import { readStudioAccount } from './codex-image-account'
import { studioCodexAccounts } from './image-studio-accounts'
import { ImageStudio } from './image-studio'
import { ImageStudioStore, IMAGE_STUDIO_SCHEMA } from './image-studio-store'

function systemState(email = 'plus@example.test'): CodexRateLimitAccountsState {
  return {
    accounts: [],
    activeAccountId: null,
    systemDefault: {
      hasAuth: true,
      authKind: 'oauth',
      email,
      providerAccountId: 'account-one',
      workspaceLabel: null
    }
  }
}

test('system login selection is tied to its identity and API keys are not subscription accounts', async () => {
  const original = systemState()
  const [account] = studioCodexAccounts(original)
  expect(account).toMatchObject({ email: 'plus@example.test', source: 'system' })
  expect(studioCodexAccounts(systemState())[0].id).toBe(account.id)
  expect(studioCodexAccounts(systemState('other@example.test'))[0].id).not.toBe(account.id)
  expect(
    studioCodexAccounts({
      ...original,
      systemDefault: { ...original.systemDefault!, providerAccountId: 'other-workspace' }
    })[0].id
  ).not.toBe(account.id)
  expect(
    studioCodexAccounts({
      ...original,
      systemDefault: { ...original.systemDefault!, authKind: 'api-key' }
    })
  ).toEqual([])
  expect(studioCodexAccounts({ accounts: [], activeAccountId: null })).toEqual([])
})

test('a changed client login fails an old selection without dispatching to the new account', async () => {
  const fixture = await createToolDatabaseFixture(IMAGE_STUDIO_SCHEMA)
  const { db } = fixture
  let state = systemState()
  let dispatched = false
  try {
    const studio = new ImageStudio(new ImageStudioStore(db), '.', {
      listAccounts: async () => state,
      probe: async (account) => ({
        id: account.id,
        name: account.email,
        ready: true,
        plan: 'plus'
      }),
      run: async () => {
        dispatched = true
        return { state: 'failed' }
      }
    })
    const [selected] = await studio.accounts()
    state = systemState('another@example.test')
    await studio.start({
      id: '80e7330a-a224-4daa-91b3-04d2f27d701a',
      accountIds: [selected.id],
      count: 1,
      prompt: 'image',
      rotateOnQuota: false
    })
    await expect.poll(async () => (await studio.list())[0].state).toBe('failed')
    expect((await studio.list())[0].attempts).toEqual([])
    expect(dispatched).toBe(false)
  } finally {
    await fixture.close()
  }
})

test('verified subscription identity is selectable for any plan but a different login is rejected', async () => {
  const [account] = studioCodexAccounts(systemState())
  for (const planType of ['free', 'plus', 'pro', 'team']) {
    const result = await readStudioAccount(account, {
      request: async () => ({ account: { type: 'chatgpt', email: account.email, planType } })
    })
    expect(result).toMatchObject({ id: account.id, ready: true, plan: planType })
  }
  const mismatch = await readStudioAccount(account, {
    request: async () => ({
      account: { type: 'chatgpt', email: 'someone-else@example.test', planType: 'plus' }
    })
  })
  expect(mismatch.ready).toBe(false)
  const apiKey = await readStudioAccount(account, {
    request: async () => ({ account: { type: 'apiKey', email: account.email } })
  })
  expect(apiKey.ready).toBe(false)
})
