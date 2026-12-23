// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { GrokAccountsSection } from './GrokAccountsSection'
import type {
  GrokAddAccountResult,
  GrokRateLimitAccountsState
} from '../../../../../../shared/agent-accounts/grok/grok-managed-accounts'
import type { GrokAccountStatus } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'

const EMPTY: GrokRateLimitAccountsState = {
  accounts: [],
  activeAccountId: null,
  systemDefault: { hasAuth: false, email: null, userId: null, teamId: null, tokenFresh: false }
}

function accountState(
  overrides: Partial<GrokRateLimitAccountsState> = {}
): GrokRateLimitAccountsState {
  return {
    accounts: [
      {
        id: 'acct-one',
        email: 'one@example.com',
        userId: 'user-1',
        teamId: 'team-1',
        createdAt: 1,
        updatedAt: 3,
        lastAuthenticatedAt: 3
      },
      {
        id: 'acct-two',
        email: 'two@example.com',
        userId: 'user-2',
        teamId: 'team-2',
        createdAt: 1,
        updatedAt: 2,
        lastAuthenticatedAt: 2,
        needsSignIn: true
      }
    ],
    activeAccountId: 'acct-one',
    systemDefault: {
      hasAuth: true,
      email: 'host@example.com',
      userId: 'u',
      teamId: 't',
      tokenFresh: true
    },
    ...overrides
  }
}

let accounts: GrokRateLimitAccountsState
let status: GrokAccountStatus
let addResult: GrokAddAccountResult
let loginListeners: ((state: {
  status: 'running'
  progress: 'waitingForBrowser'
  authUrl: string | null
}) => void)[]

const list = vi.fn(async () => accounts)
const select = vi.fn(async ({ accountId }: { accountId: string | null }) => {
  accounts = { ...accounts, activeAccountId: accountId }
  return accounts
})
const rename = vi.fn(
  async ({ accountId, displayName }: { accountId: string; displayName: string | null }) => {
    accounts = {
      ...accounts,
      accounts: accounts.accounts.map((a) =>
        a.id === accountId ? { ...a, displayName: displayName ?? undefined } : a
      )
    }
    return accounts
  }
)
const remove = vi.fn(async ({ accountId }: { accountId: string }) => {
  accounts = { ...accounts, accounts: accounts.accounts.filter((a) => a.id !== accountId) }
  return accounts
})
const add = vi.fn(async () => addResult)
const cancelLogin = vi.fn(async () => true)
const refreshGrokRateLimits = vi.fn(async () => undefined)

function installApi(): void {
  Object.assign(window, {
    api: {
      preflight: {},
      grokAccounts: {
        getStatus: vi.fn(async () => status),
        list,
        add,
        cancelLogin,
        getLoginState: vi.fn(async () => ({ status: 'idle' })),
        onLoginStateChanged: (cb: (state: never) => void) => {
          loginListeners.push(cb as never)
          return () => {}
        },
        select,
        rename,
        remove,
        openDocs: vi.fn(async () => true)
      }
    }
  })
}

beforeEach(() => {
  accounts = EMPTY
  status = { signedIn: false, email: null, teamId: null, tokenFresh: false, error: null }
  addResult = { outcome: 'cancelled', state: EMPTY }
  loginListeners = []
  list.mockClear()
  select.mockClear()
  rename.mockClear()
  remove.mockClear()
  add.mockClear()
  refreshGrokRateLimits.mockClear()
  installApi()
  useAppStore.setState({
    rateLimits: {
      ...useAppStore.getState().rateLimits,
      grok: null,
      grokAuthConfigured: false
    },
    usagePercentageDisplay: 'used',
    refreshGrokRateLimits
  } as never)
})

afterEach(async () => {
  cleanup()
  await setRendererUiLanguage('en')
  useAppStore.setState(useAppStore.getInitialState(), true)
})

async function renderSection(): Promise<void> {
  render(<GrokAccountsSection />)
  await waitFor(() => expect(list).toHaveBeenCalled())
}

describe('GrokAccountsSection', () => {
  it('shows the empty state with an Add account button when nothing is signed in', async () => {
    await renderSection()
    expect(await screen.findByText(/No Grok accounts yet/)).toBeTruthy()
    const addButton = screen.getByRole('button', { name: /Add account/i })
    expect(addButton).toBeTruthy()
    expect(screen.getByRole('button', { name: /Refresh usage/i })).toBeTruthy()
    expect(screen.queryByText(/^In use$/)).toBeNull()
    expect(document.querySelector('[data-grok-account-active]')).toBeNull()
  })

  it('uses plain Chinese and does not mark an empty login as in use', async () => {
    await setRendererUiLanguage('zh')
    await renderSection()
    expect(await screen.findByRole('button', { name: '添加账号' })).toBeTruthy()
    expect(screen.getByText(/还没有 Grok 账号/)).toBeTruthy()
    expect(screen.queryByText('使用中')).toBeNull()
    expect(screen.queryByText('System Default')).toBeNull()
    expect(screen.queryByText('In use')).toBeNull()
  })

  it('explains how to install the Grok tool when the CLI is missing', async () => {
    addResult = {
      outcome: 'cliMissing',
      state: EMPTY,
      installCommand: 'npm install -g @xai-official/grok',
      docsUrl: 'https://docs.x.ai/build/overview'
    }
    await renderSection()
    fireEvent.click(screen.getByRole('button', { name: /Add account/i }))
    expect(await screen.findByText(/Grok tool is not installed yet/i)).toBeTruthy()
    expect(screen.getByText(/npm install -g @xai-official\/grok/)).toBeTruthy()
  })

  it('lists saved accounts with an in-use badge and a sign-in warning for expired ones', async () => {
    accounts = accountState()
    await renderSection()
    expect(screen.getByText('one@example.com')).toBeTruthy()
    expect(screen.getByText('two@example.com')).toBeTruthy()
    expect(screen.getAllByText(/In use/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/Sign in again/i)).toBeTruthy()
  })

  it('switches the active account when Use is pressed', async () => {
    accounts = accountState()
    await renderSection()
    const twoRow = document.querySelector('[data-grok-account-row="acct-two"]') as HTMLElement
    const useButton = within(twoRow).getByRole('button', { name: /^Use$/ })
    await act(async () => {
      fireEvent.click(useButton)
    })
    await waitFor(() => expect(select).toHaveBeenCalledWith({ accountId: 'acct-two' }))
    expect(refreshGrokRateLimits).toHaveBeenCalled()
  })

  it('starts a sign-in when Add account is pressed and shows progress with a cancel button', async () => {
    let resolveAdd: (value: GrokAddAccountResult) => void = () => {}
    add.mockImplementationOnce(
      () =>
        new Promise<GrokAddAccountResult>((resolve) => {
          resolveAdd = resolve
        })
    )
    await renderSection()
    fireEvent.click(screen.getByRole('button', { name: /Add account/i }))
    expect(await screen.findByText(/Waiting for you to finish signing in/i)).toBeTruthy()
    await act(async () => {
      loginListeners.forEach((cb) =>
        cb({ status: 'running', progress: 'waitingForBrowser', authUrl: 'https://auth.x.ai/x' })
      )
    })
    expect(await screen.findByRole('link', { name: /Open sign-in page/i })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Cancel sign-in/i }))
    await waitFor(() => expect(cancelLogin).toHaveBeenCalled())
    await act(async () => {
      resolveAdd({ outcome: 'cancelled', state: accounts })
    })
  })

  it('renames an account through the dialog', async () => {
    accounts = accountState()
    await renderSection()
    const renameButtons = screen.getAllByRole('button', { name: /Rename/i })
    fireEvent.click(renameButtons[0]!)
    const input = await screen.findByDisplayValue('')
    fireEvent.change(input, { target: { value: 'Work' } })
    fireEvent.click(screen.getByRole('button', { name: /Save/i }))
    await waitFor(() => expect(rename).toHaveBeenCalled())
    expect(rename).toHaveBeenCalledWith({ accountId: 'acct-one', displayName: 'Work' })
  })

  it('asks for confirmation before removing an account', async () => {
    accounts = accountState()
    await renderSection()
    const removeButtons = screen.getAllByRole('button', { name: /Remove/i })
    fireEvent.click(removeButtons[0]!)
    expect(await screen.findByText(/Remove Grok account\?/i)).toBeTruthy()
    const confirm = screen
      .getAllByRole('button', { name: /Remove/i })
      .find((button) => button.closest('[role="dialog"]'))
    expect(confirm).toBeTruthy()
    fireEvent.click(confirm!)
    await waitFor(() => expect(remove).toHaveBeenCalledWith({ accountId: 'acct-one' }))
  })
})
