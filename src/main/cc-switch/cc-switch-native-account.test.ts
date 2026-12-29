import { expect, test } from 'vitest'
import { readCcSwitchNativeAccount } from './cc-switch-native-account'
import { getSystemCodexHomePath } from '../codex/configuration/homes/codex-home-paths'
import type { CodexManagedAccount } from '../../shared/agent-accounts/managed-account-types'

const account = (id: string, home: string): CodexManagedAccount => ({
  id,
  email: `${id}@example.test`,
  managedHomePath: home,
  createdAt: 1,
  updatedAt: 1,
  lastAuthenticatedAt: 1
})

test('the running home identifies its own account, independent of another selected account', async () => {
  const accounts = [
    account('running', '/accounts/running'),
    account('selected', '/accounts/selected')
  ]
  const identity = await readCcSwitchNativeAccount('/accounts/running', 'running', {
    getSettings: () => ({
      codexManagedAccounts: accounts,
      managedAccountDisplayNames: { codex: { running: '工作账号' } }
    }),
    readCodexAccounts: async () => ({ accounts: [], activeAccountId: 'selected' })
  })
  expect(identity).toEqual({
    kind: 'account',
    accountId: 'running',
    email: 'running@example.test',
    displayName: '工作账号',
    source: 'running'
  })
})

test('an unrecognized home never borrows the globally selected identity', async () => {
  const identity = await readCcSwitchNativeAccount('/custom/unknown', 'next-turn', {
    getSettings: () => ({ codexManagedAccounts: [account('selected', '/accounts/selected')] }),
    readCodexAccounts: async () => ({ accounts: [], activeAccountId: 'selected' })
  })
  expect(identity).toEqual({ kind: 'unknown', source: 'next-turn' })
})

test('system API credentials do not claim a ChatGPT subscription identity', async () => {
  const identity = await readCcSwitchNativeAccount(getSystemCodexHomePath(), 'next-turn', {
    getSettings: () => ({ codexManagedAccounts: [] }),
    readCodexAccounts: async () => ({
      accounts: [],
      activeAccountId: null,
      systemDefault: {
        hasAuth: true,
        authKind: 'api-key',
        email: null,
        providerAccountId: null,
        workspaceLabel: null
      }
    })
  })
  expect(identity).toEqual({ kind: 'api-key', source: 'next-turn' })
})

test('system default home resolves to folded managed accountId when workspace matches', async () => {
  const managed: CodexManagedAccount = {
    ...account('managed-team', '/accounts/managed-team'),
    email: 'owner@example.test',
    providerAccountId: 'ws-team-1',
    workspaceAccountId: 'ws-team-1'
  }
  const identity = await readCcSwitchNativeAccount(getSystemCodexHomePath(), 'next-turn', {
    getSettings: () => ({ codexManagedAccounts: [managed] }),
    readCodexAccounts: async () => ({
      accounts: [],
      activeAccountId: null,
      systemDefault: {
        hasAuth: true,
        authKind: 'oauth',
        email: 'owner@example.test',
        providerAccountId: 'ws-team-1',
        workspaceAccountId: 'ws-team-1',
        workspaceLabel: 'Team'
      }
    })
  })
  expect(identity).toMatchObject({
    kind: 'account',
    accountId: 'managed-team',
    email: 'owner@example.test'
  })
})

test('system default home stays system when same email belongs to a distinct workspace', async () => {
  const managed: CodexManagedAccount = {
    ...account('managed-team', '/accounts/managed-team'),
    email: 'owner@example.test',
    providerAccountId: 'ws-team-1',
    workspaceAccountId: 'ws-team-1'
  }
  const identity = await readCcSwitchNativeAccount(getSystemCodexHomePath(), 'next-turn', {
    getSettings: () => ({ codexManagedAccounts: [managed] }),
    readCodexAccounts: async () => ({
      accounts: [],
      activeAccountId: null,
      systemDefault: {
        hasAuth: true,
        authKind: 'oauth',
        email: 'owner@example.test',
        providerAccountId: 'ws-personal',
        workspaceAccountId: 'ws-personal',
        workspaceLabel: 'Personal'
      }
    })
  })
  expect(identity).toMatchObject({
    kind: 'account',
    accountId: 'system',
    email: 'owner@example.test'
  })
})
