// @vitest-environment happy-dom

import { readFileSync } from 'node:fs'
import { Profiler } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import type { TavroProfileAuthStatus } from '../../../../../shared/tavro-profiles/tavro-profiles'
import { SidebarTavroAccountMenu } from './SidebarTavroAccountMenu'

const SIGNED_IN: TavroProfileAuthStatus = {
  activeProfileId: 'local-default',
  configured: true,
  state: 'connected',
  persistence: 'none',
  cloud: {
    cloudProfileId: 'cloud-1',
    userId: 'user-1',
    email: 'alex@example.com',
    displayName: 'Alex Chen',
    linkedAt: 1
  }
}

function renderMenu() {
  const utils = render(
    <TooltipProvider>
      <SidebarTavroAccountMenu />
    </TooltipProvider>
  )
  const trigger = utils.container.querySelector<HTMLButtonElement>(
    '[data-sidebar-tavro-account-button]'
  )!
  const gear = utils.container.querySelector<HTMLButtonElement>('[data-sidebar-settings-button]')!
  return { ...utils, trigger, gear }
}

function expectAccountToolActions(signedIn: boolean) {
  expect(document.querySelector('[data-sidebar-account-menu]')).not.toBeNull()
  const actions = signedIn
    ? ['add-account', 'pet', 'environment', 'updates', 'about', 'sign-out']
    : ['add-account', 'pet', 'environment', 'updates', 'about']
  expect(
    Array.from(document.querySelectorAll('[data-account-menu-item]'), (item) =>
      item.getAttribute('data-account-menu-item')
    )
  ).toEqual(actions)
  expect(screen.getByText('Add account')).toBeTruthy()
  expect(screen.getByRole('switch', { name: 'Hide Tavro Pet', checked: true })).toBeTruthy()
  expect(screen.getByText('Environment check')).toBeTruthy()
  expect(screen.getByText('Check for updates')).toBeTruthy()
  expect(screen.getByText('About Tavro')).toBeTruthy()
}

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  await setRendererUiLanguage('en')
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('SidebarTavroAccountMenu signed-in / signed-out states', () => {
  it('opens Settings directly from the gear and keeps utility actions under account management', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Macintosh')
    const openSettingsPage = vi.fn()
    const openSettingsTarget = vi.fn()
    const signOutCurrentTavroProfile = vi.fn().mockResolvedValue(true)
    useAppStore.setState({
      tavroProfileAuthStatus: SIGNED_IN,
      openSettingsPage,
      openSettingsTarget,
      signOutCurrentTavroProfile
    } as never)
    const { trigger, gear } = renderMenu()

    expect(trigger.getAttribute('data-sidebar-tavro-account-state')).toBe('signed-in')
    expect(trigger.getAttribute('aria-label')).toBe('Alex Chen')
    expect(trigger.getAttribute('title')).toBe('Alex Chen')
    expect(trigger.querySelector('[data-sidebar-tavro-account-label]')).toBeNull()
    expect(trigger.querySelector('.rounded-full')?.textContent).toBe('A')

    fireEvent.click(gear)
    expect(openSettingsPage).toHaveBeenCalledTimes(1)
    expect(openSettingsTarget).toHaveBeenCalledWith({ pane: 'general', repoId: null })
    expect(document.querySelector('[data-sidebar-account-menu]')).toBeNull()

    openSettingsPage.mockClear()
    openSettingsTarget.mockClear()

    fireEvent.click(trigger)
    const menu = document.querySelector('[data-sidebar-account-menu]')!
    expect(menu).not.toBeNull()
    expect(document.querySelector('[data-sidebar-tavro-account-card]')?.textContent).toContain(
      'Alex Chen'
    )
    expect(document.querySelector('[data-sidebar-tavro-account-card]')?.textContent).toContain(
      'alex@example.com'
    )
    expect(screen.getByText('Manage account')).toBeTruthy()
    expectAccountToolActions(true)
    expect(menu.querySelector('[data-account-menu-item="sign-out"]')?.textContent).toContain(
      'Sign out'
    )

    fireEvent.click(document.querySelector('[data-account-menu-manage]')!)
    expect(openSettingsPage).toHaveBeenCalledTimes(1)
    expect(openSettingsTarget).toHaveBeenCalledWith({ pane: 'tavro-account', repoId: null })

    fireEvent.click(trigger)
    fireEvent.click(document.querySelector('[data-account-menu-item="sign-out"]')!)
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull())
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    })
    await waitFor(() => expect(signOutCurrentTavroProfile).toHaveBeenCalledTimes(1))
  })

  it('shows the signed-out dashed avatar and Sign in to Tavro, with tool actions below sign-in CTA', () => {
    const openSettingsPage = vi.fn()
    const openSettingsTarget = vi.fn()
    useAppStore.setState({
      tavroProfileAuthStatus: { ...SIGNED_IN, state: 'local', cloud: undefined },
      openSettingsPage,
      openSettingsTarget
    } as never)
    const { trigger } = renderMenu()

    expect(trigger.getAttribute('data-sidebar-tavro-account-state')).toBe('signed-out')
    expect(trigger.getAttribute('aria-label')).toBe('Sign in to Tavro')
    expect(trigger.getAttribute('title')).toBe('Sign in to Tavro')
    const dashedAvatar = trigger.querySelector('[data-sidebar-tavro-account-dashed-avatar]')
    expect(dashedAvatar?.className).toContain('border-dashed')
    expect(dashedAvatar?.className).toContain('rounded-full')
    expect(trigger.querySelector('[data-sidebar-tavro-account-label]')).toBeNull()

    fireEvent.click(trigger)
    expect(
      document.querySelector('[data-sidebar-tavro-account-signed-out]')?.textContent
    ).toContain('Not signed in to Tavro')
    expect(document.querySelector('[data-account-menu-sign-in]')?.textContent).toContain('Sign in')
    expect(document.querySelector('[data-account-menu-item="sign-out"]')).toBeNull()
    expect(document.querySelector('[data-sidebar-tavro-account-card]')).toBeNull()
    expect(document.querySelector('[data-account-menu-manage]')).toBeNull()
    expectAccountToolActions(false)

    fireEvent.click(document.querySelector('[data-account-menu-sign-in]')!)
    expect(openSettingsPage).toHaveBeenCalledTimes(1)
    expect(openSettingsTarget).toHaveBeenCalledWith({ pane: 'tavro-account', repoId: null })
  })

  it('keeps all utility actions available without a profile and toggles the pet in place', () => {
    const updateSettings = vi.fn().mockResolvedValue(undefined)
    useAppStore.setState({ updateSettings })
    const { trigger } = renderMenu()
    fireEvent.click(trigger)
    expectAccountToolActions(false)
    fireEvent.click(screen.getByRole('switch'))
    expect(updateSettings).toHaveBeenCalledWith({ nativeChatPixelCompanion: false })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
  })

  it('opens AI provider accounts settings from the account menu Add account row', () => {
    const openSettingsPage = vi.fn()
    const openSettingsTarget = vi.fn()
    useAppStore.setState({
      tavroProfileAuthStatus: { ...SIGNED_IN, state: 'local', cloud: undefined },
      openSettingsPage,
      openSettingsTarget
    } as never)
    const { trigger } = renderMenu()
    fireEvent.click(trigger)
    fireEvent.click(document.querySelector('[data-account-menu-item="add-account"]')!)
    expect(openSettingsPage).toHaveBeenCalledTimes(1)
    expect(openSettingsTarget).toHaveBeenCalledWith({ pane: 'accounts', repoId: null })
    expect(document.querySelector('[data-sidebar-account-menu]')).toBeNull()
  })

  it('renders a top-right close button in the account-menu updates popover and closes it on click', () => {
    const { trigger } = renderMenu()
    fireEvent.click(trigger)
    fireEvent.click(document.querySelector('[data-account-menu-item="updates"]')!)

    const popover = document.querySelector('[data-update-center-popover]')
    expect(popover).not.toBeNull()
    const closeButtons = popover!.querySelectorAll<HTMLButtonElement>('[data-update-center-close]')
    expect(closeButtons).toHaveLength(1)
    expect(closeButtons[0].getAttribute('aria-label')).toBe('Close')

    fireEvent.click(closeButtons[0])
    expect(document.querySelector('[data-update-center-popover]')).toBeNull()
  })

  it('uses 偏好设置 on the direct gear button and 去登录 in the Chinese account menu', async () => {
    await act(async () => {
      await setRendererUiLanguage('zh')
    })
    const { trigger, gear, container } = renderMenu()

    expect(trigger.getAttribute('aria-label')).toBe('登录 Tavro')
    expect(gear.getAttribute('aria-label')).toBe('偏好设置')
    expect(trigger.querySelector('[data-sidebar-tavro-account-label]')).toBeNull()
    expect(container.querySelector('[data-sidebar-proxy-status]')).toBeNull()
    fireEvent.click(trigger)

    const account = document.querySelector('[data-sidebar-account-menu]')!
    expect(account.textContent).toContain('未登录 Tavro')
    expect(account.querySelector('[data-account-menu-sign-in]')?.textContent).toContain('去登录')
    expect(account.textContent).toContain('添加账号')
    expect(account.textContent).toContain('环境检测')
    expect(account.textContent).toContain('检查更新')
    expect(account.textContent).toContain('关于 Tavro')
  })

  it('auto-opens the restart/later card first, switches to the yellow bar after Later, and reopens the card from the bar', async () => {
    const prevApp = window.api?.app
    let notifyUpdated: (() => void) | null = null
    window.api = {
      ...window.api,
      app: {
        ...prevApp,
        onAppBundleUpdated: (cb: () => void) => {
          notifyUpdated = cb
          return () => {
            notifyUpdated = null
          }
        },
        getAppBundleUpdatedState: async () => false
      }
    } as typeof window.api

    try {
      const { trigger, gear } = renderMenu()
      expect(document.querySelector('[data-sidebar-update-bar]')).toBeNull()
      expect(document.querySelector('[data-sidebar-restart-confirm]')).toBeNull()
      expect(gear.querySelector('[data-sidebar-update-dot]')).toBeNull()

      await act(async () => {
        notifyUpdated?.()
      })

      // Stage 1: only the white/black restart card opens; yellow bar stays hidden.
      expect(document.querySelector('[data-sidebar-update-bar]')).toBeNull()
      expect(gear.querySelector('[data-sidebar-update-dot]')).not.toBeNull()
      const card = document.querySelector('[data-sidebar-restart-confirm]')
      expect(card).not.toBeNull()
      expect(card?.textContent).toContain('Restart')
      expect(card?.textContent).toContain('Later')

      // Stage 2: clicking Later closes the card and reveals the yellow reminder bar.
      fireEvent.click(screen.getByRole('button', { name: 'Later' }))
      expect(document.querySelector('[data-sidebar-restart-confirm]')).toBeNull()
      const yellowBar = document.querySelector('[data-sidebar-update-bar]')
      expect(yellowBar).not.toBeNull()
      expect(yellowBar?.textContent).toContain('New version installed')

      // Clicking Restart on the yellow bar reopens the card and hides the bar again.
      fireEvent.click(yellowBar!.querySelector('button')!)
      expect(document.querySelector('[data-sidebar-restart-confirm]')).not.toBeNull()
      expect(document.querySelector('[data-sidebar-update-bar]')).toBeNull()

      // Avatar menu also shows Restart to update with a matching amber dot.
      fireEvent.click(trigger)
      const restartRow = document.querySelector('[data-account-menu-item="restart-to-update"]')
      expect(restartRow).not.toBeNull()
      expect(restartRow?.querySelector('[data-account-menu-update-dot]')).not.toBeNull()
    } finally {
      if (window.api) {
        window.api = { ...window.api, app: prevApp } as typeof window.api
      }
    }
  })
})

describe('sidebar menu copy parity', () => {
  it('keeps English and Chinese catalogs symmetric for the new menu and quota labels', () => {
    const readCatalog = (
      locale: string
    ): {
      sidebar: {
        accountQuota: Record<string, string>
        accountMenu: Record<string, string>
      }
      modelRoute: Record<string, string>
    } =>
      JSON.parse(
        readFileSync(`${process.cwd()}/src/renderer/src/i18n/locales/${locale}.json`, 'utf8')
      )
    const en = readCatalog('en')
    const zh = readCatalog('zh')

    expect(Object.keys(en.sidebar.accountMenu).sort()).toEqual(
      Object.keys(zh.sidebar.accountMenu).sort()
    )
    expect(Object.keys(en.sidebar.accountQuota).sort()).toEqual(
      Object.keys(zh.sidebar.accountQuota).sort()
    )
    for (const value of [
      ...Object.values(en.sidebar.accountMenu),
      ...Object.values(zh.sidebar.accountMenu),
      ...Object.values(en.sidebar.accountQuota),
      ...Object.values(zh.sidebar.accountQuota)
    ]) {
      expect(value.trim().length).toBeGreaterThan(0)
    }
    expect(en.sidebar.accountMenu.preferences).toBe('Preferences')
    expect(zh.sidebar.accountMenu.preferences).toBe('偏好设置')
    expect(en.sidebar.accountMenu.signInToTavro).toBe('Sign in to Tavro')
    expect(zh.sidebar.accountMenu.signInToTavro).toBe('登录 Tavro')
    expect(en.sidebar.accountMenu.goToSignIn).toBe('Sign in')
    expect(zh.sidebar.accountMenu.goToSignIn).toBe('去登录')
    expect(en.sidebar.accountQuota.weeklyLabel).toBe('Wk')
    expect(zh.sidebar.accountQuota.weeklyLabel).toBe('周')
    expect(en.modelRoute.quotaWeeklyShort).toBe('Wk')
    expect(zh.modelRoute.quotaWeeklyShort).toBe('周')
  })
})

describe('SidebarTavroAccountMenu mount stability', () => {
  it('mounts and opens the menu without an infinite re-render loop', async () => {
    useAppStore.setState({ tavroProfileAuthStatus: SIGNED_IN } as never)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    let commits = 0
    render(
      <Profiler
        id="sidebar-tavro-account"
        onRender={() => {
          commits += 1
        }}
      >
        <TooltipProvider>
          <SidebarTavroAccountMenu />
        </TooltipProvider>
      </Profiler>
    )
    await act(async () => {
      await Promise.resolve()
    })
    const trigger = document.querySelector<HTMLButtonElement>(
      '[data-sidebar-tavro-account-button]'
    )!
    fireEvent.click(trigger)
    await act(async () => {
      await Promise.resolve()
    })
    expect(document.querySelector('[data-sidebar-account-menu]')).not.toBeNull()
    expect(commits).toBeLessThan(12)
    expect(
      errorSpy.mock.calls.some((call) => String(call[0]).includes('Maximum update depth'))
    ).toBe(false)
    errorSpy.mockRestore()
  })
})
