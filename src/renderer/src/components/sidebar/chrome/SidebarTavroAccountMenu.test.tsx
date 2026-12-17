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
    '[data-sidebar-settings-button]'
  )!
  return { ...utils, trigger }
}

afterEach(async () => {
  cleanup()
  await setRendererUiLanguage('en')
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('SidebarTavroAccountMenu signed-in / signed-out states', () => {
  it('shows the signed-in avatar and nickname, then account card, Preferences, system rows, and Sign out', async () => {
    const openSettingsPage = vi.fn()
    const openSettingsTarget = vi.fn()
    const signOutCurrentTavroProfile = vi.fn().mockResolvedValue(true)
    useAppStore.setState({
      tavroProfileAuthStatus: SIGNED_IN,
      openSettingsPage,
      openSettingsTarget,
      signOutCurrentTavroProfile
    } as never)
    const { trigger } = renderMenu()

    expect(trigger.getAttribute('data-sidebar-tavro-account-state')).toBe('signed-in')
    expect(trigger.textContent).toContain('Alex Chen')
    expect(trigger.textContent).not.toContain('Preferences')
    expect(trigger.textContent).not.toContain('Sign in to Tavro')
    expect(trigger.querySelector('.rounded-full')?.textContent).toBe('A')

    fireEvent.click(trigger)
    const menu = document.querySelector('[data-sidebar-settings-menu]')!
    expect(menu).not.toBeNull()
    expect(document.querySelector('[data-sidebar-tavro-account-card]')?.textContent).toContain(
      'Alex Chen'
    )
    expect(document.querySelector('[data-sidebar-tavro-account-card]')?.textContent).toContain(
      'alex@example.com'
    )
    expect(document.querySelector('[data-account-menu-manage]')).not.toBeNull()
    expect(
      Array.from(document.querySelectorAll('[data-account-menu-item]')).map((item) =>
        item.getAttribute('data-account-menu-item')
      )
    ).toEqual(['add-account', 'settings', 'pet', 'environment', 'updates', 'about', 'sign-out'])
    expect(menu.querySelector('[data-account-menu-item="settings"]')?.textContent).toContain(
      'Preferences'
    )
    expect(menu.querySelector('[data-account-menu-hint="settings"]')?.textContent).toBe('⌘,')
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

  it('shows the signed-out dashed avatar and Sign in to Tavro, with a Not signed in prompt and go-to-sign-in CTA', () => {
    const openSettingsPage = vi.fn()
    const openSettingsTarget = vi.fn()
    useAppStore.setState({
      tavroProfileAuthStatus: { ...SIGNED_IN, state: 'local', cloud: undefined },
      openSettingsPage,
      openSettingsTarget
    } as never)
    const { trigger } = renderMenu()

    expect(trigger.getAttribute('data-sidebar-tavro-account-state')).toBe('signed-out')
    expect(trigger.textContent).toContain('Sign in to Tavro')
    const dashedAvatar = trigger.querySelector('[data-sidebar-tavro-account-dashed-avatar]')
    expect(dashedAvatar?.className).toContain('border-dashed')
    expect(dashedAvatar?.className).toContain('rounded-full')
    expect(trigger.querySelector('[data-sidebar-tavro-account-label]')?.textContent).toBe(
      'Sign in to Tavro'
    )

    fireEvent.click(trigger)
    expect(
      document.querySelector('[data-sidebar-tavro-account-signed-out]')?.textContent
    ).toContain('Not signed in to Tavro')
    expect(document.querySelector('[data-account-menu-sign-in]')?.textContent).toContain('Sign in')
    expect(document.querySelector('[data-account-menu-item="sign-out"]')).toBeNull()
    expect(
      Array.from(document.querySelectorAll('[data-account-menu-item]')).map((item) =>
        item.getAttribute('data-account-menu-item')
      )
    ).toEqual(['add-account', 'settings', 'pet', 'environment', 'updates', 'about'])

    fireEvent.click(document.querySelector('[data-account-menu-sign-in]')!)
    expect(openSettingsPage).toHaveBeenCalledTimes(1)
    expect(openSettingsTarget).toHaveBeenCalledWith({ pane: 'tavro-account', repoId: null })
  })

  it('opens AI provider accounts settings from the user menu Add account row', () => {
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
    expect(document.querySelector('[data-sidebar-settings-menu]')).toBeNull()
  })

  it('uses 偏好设置 and 去登录 in the Chinese locale without duplicating the trigger label', async () => {
    await act(async () => {
      await setRendererUiLanguage('zh')
    })
    const { trigger } = renderMenu()

    expect(trigger.textContent).toContain('登录 Tavro')
    expect(trigger.textContent).not.toContain('偏好设置')
    fireEvent.click(trigger)

    const menu = document.querySelector('[data-sidebar-settings-menu]')!
    expect(menu.textContent).toContain('未登录 Tavro')
    expect(menu.querySelector('[data-account-menu-sign-in]')?.textContent).toContain('去登录')
    expect(menu.querySelector('[data-account-menu-item="settings"]')?.textContent).toContain(
      '偏好设置'
    )
    expect(menu.querySelector('[data-account-menu-item="settings"]')?.textContent).not.toMatch(
      /^设置/
    )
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
    const trigger = document.querySelector<HTMLButtonElement>('[data-sidebar-settings-button]')!
    fireEvent.click(trigger)
    await act(async () => {
      await Promise.resolve()
    })
    expect(document.querySelector('[data-sidebar-settings-menu]')).not.toBeNull()
    expect(commits).toBeLessThan(12)
    expect(
      errorSpy.mock.calls.some((call) => String(call[0]).includes('Maximum update depth'))
    ).toBe(false)
    errorSpy.mockRestore()
  })
})
