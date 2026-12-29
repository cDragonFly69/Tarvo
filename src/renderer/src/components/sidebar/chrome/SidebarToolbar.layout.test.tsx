// @vitest-environment happy-dom

import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import {
  DEFAULT_LEFT_SIDEBAR_WIDTH,
  LEGACY_DEFAULT_LEFT_SIDEBAR_WIDTH,
  MIN_LEFT_SIDEBAR_WIDTH,
  getDefaultPersistedState
} from '../../../../../shared/tavro-profiles/constants'
import { normalizeLoadedUiState } from '../../../../../main/persistence/loading-store/profile-loading/normalize-loaded-ui-state'
import { sanitizePersistedSidebarWidth } from '../../../store/slices/ui/ui-slice-hydration-sanitizers'
import { clampSidebarResizeWidth, getNextSidebarResizeWidth } from '@/hooks/useSidebarResize'
import SidebarToolbar from './SidebarToolbar'

vi.mock('./SidebarAccountSwitcher', () => ({
  SidebarAccountSwitcher: () => <div data-testid="account-switcher" />
}))

beforeEach(() => {
  vi.stubGlobal('window', Object.assign(window, { api: undefined }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

function renderToolbar() {
  return render(
    <TooltipProvider>
      <SidebarToolbar />
    </TooltipProvider>
  )
}

describe('SidebarToolbar layout & sidebar width defaults', () => {
  it('renders two-tier footer with quota/update status row above identity/settings row', () => {
    const { container } = renderToolbar()

    const switcher = screen.getByTestId('account-switcher')
    const statusRow = switcher.parentElement as HTMLElement
    expect(statusRow.hasAttribute('data-sidebar-status-row')).toBe(true)
    expect(statusRow.classList.contains('flex-nowrap')).toBe(true)
    expect(statusRow.className).toContain('empty:hidden')

    const settingsRow = container.querySelector<HTMLElement>('[data-sidebar-settings-row]')!
    expect(settingsRow).not.toBeNull()
    expect(settingsRow.classList.contains('flex-nowrap')).toBe(true)

    const toolbar = container.querySelector<HTMLElement>('[data-sidebar-toolbar]')
    expect(toolbar?.classList.contains('bg-worktree-sidebar')).toBe(true)
    expect(toolbar?.classList.contains('shrink-0')).toBe(true)
    expect(toolbar?.className).not.toContain('border-t')
    expect(toolbar?.className).not.toContain('border-worktree-sidebar-border')

    // No update exists: the fine icon is not rendered at all and occupies no space.
    expect(container.querySelector('[data-sidebar-update-icon]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Workspace board' })).toBeNull()
    expect(container.querySelector('[data-sidebar-update-banner]')).toBeNull()

    const settings = container.querySelector<HTMLButtonElement>('[data-sidebar-settings-button]')
    expect(settings).not.toBeNull()
    expect(settings?.classList.contains('shrink-0')).toBe(true)
    expect(settingsRow.lastElementChild).toBe(settings)
    const identity = container.querySelector('[data-sidebar-tavro-account-button]')
    expect(settingsRow.firstElementChild).toBe(identity)
    expect(identity?.className).toContain('min-w-0')
    expect(container.querySelector('[data-sidebar-tavro-account-label]')?.className).toContain(
      'truncate'
    )
    expect(identity?.getAttribute('data-sidebar-tavro-account-state')).toBe('signed-out')
    expect(identity?.getAttribute('aria-label')).toBe('Sign in to Tavro')
    expect(settings?.getAttribute('aria-label')).toBe('Preferences')

    const openSettingsPage = vi.fn()
    const openSettingsTarget = vi.fn()
    useAppStore.setState({ openSettingsPage, openSettingsTarget } as never)
    act(() => {
      settings?.click()
    })
    expect(document.querySelector('[data-sidebar-settings-menu]')).not.toBeNull()
    expect(document.querySelector('[data-sidebar-account-switch-view]')).toBeNull()
    expect(document.querySelector('[data-account-menu-item="settings"]')?.textContent).toContain(
      'Preferences'
    )
    act(() => {
      document.querySelector<HTMLButtonElement>('[data-account-menu-item="settings"]')?.click()
    })
    expect(openSettingsPage).toHaveBeenCalledTimes(1)
    expect(openSettingsTarget).toHaveBeenCalledWith({ pane: 'general', repoId: null })
  })

  it('shows only the fine update icon on demand with available, downloading, and restart states', () => {
    const { container } = renderToolbar()
    const getUpdateBtn = () => container.querySelector<HTMLElement>('[data-sidebar-update-icon]')

    expect(getUpdateBtn()).toBeNull()
    act(() => {
      useAppStore.setState({
        updateStatus: { state: 'available', version: '2.1.0', changelog: null }
      })
    })
    expect(getUpdateBtn()?.getAttribute('data-update-state')).toBe('available')
    expect(getUpdateBtn()?.closest('[data-sidebar-status-row]')).not.toBeNull()
    expect(getUpdateBtn()?.closest('[data-sidebar-settings-row]')).toBeNull()
    expect(getUpdateBtn()?.closest('[data-sidebar-toolbar-row]')).toBeNull()
    expect(getUpdateBtn()?.querySelector('[data-sidebar-update-dot]')).not.toBeNull()
    // Pure icon button: no circular ring/fill background.
    expect(getUpdateBtn()?.className).not.toContain('rounded-full')
    expect(getUpdateBtn()?.className).not.toContain('bg-primary')
    expect(getUpdateBtn()?.className).not.toContain('border')

    act(() => {
      useAppStore.setState({
        updateStatus: { state: 'downloading', version: '2.1.0', percent: 64 }
      })
    })
    expect(getUpdateBtn()?.getAttribute('data-update-state')).toBe('downloading')
    expect(getUpdateBtn()?.getAttribute('data-sidebar-update-pill')).toBe('downloading')
    expect(getUpdateBtn()?.textContent).toContain('64%')
    expect(
      getUpdateBtn()?.querySelector<HTMLElement>('[data-sidebar-update-progress-fill]')?.style.width
    ).toBe('64%')
    expect(
      container
        .querySelector('[data-sidebar-status-row]')
        ?.getAttribute('data-sidebar-footer-update-phase')
    ).toBe('downloading')

    act(() => {
      useAppStore.setState({
        updateStatus: { state: 'downloaded', version: '2.1.0' }
      })
    })
    expect(getUpdateBtn()?.getAttribute('data-update-state')).toBe('ready')
    expect(getUpdateBtn()?.getAttribute('data-sidebar-update-pill')).toBe('ready')
    expect(getUpdateBtn()?.querySelector('[data-sidebar-update-restart-label]')).not.toBeNull()
    expect(getUpdateBtn()?.querySelector('.lucide-rotate-cw')).not.toBeNull()
    expect(
      container
        .querySelector('[data-sidebar-status-row]')
        ?.getAttribute('data-sidebar-footer-update-phase')
    ).toBe('ready')
  })

  it('shows the fine failed update icon when an update fails', () => {
    const { container } = renderToolbar()
    act(() => {
      useAppStore.setState({
        updateStatus: {
          state: 'error',
          message: 'network',
          version: '2.1.0',
          retryable: true
        }
      })
    })
    const button = container.querySelector<HTMLElement>('[data-sidebar-update-icon]')
    expect(button?.getAttribute('data-update-state')).toBe('failed')
    expect(button?.querySelector('.lucide-circle-alert')).not.toBeNull()
    expect(button?.className).toContain('text-destructive')
  })

  it('uses a generic download-percent tooltip when app version is empty', () => {
    const { container } = renderToolbar()
    act(() => {
      useAppStore.setState({
        updateStatus: { state: 'downloading', version: '', percent: 55 }
      })
    })
    const button = container.querySelector<HTMLElement>('[data-sidebar-update-icon]')
    const label = button?.getAttribute('aria-label') ?? ''
    expect(label).toContain('55%')
    expect(label).not.toContain('v ')
    expect(label).not.toContain('v(')
    expect(button?.textContent).toContain('55%')
  })

  it('keeps the fine update icon quiet while the update details card is open', async () => {
    const { container } = renderToolbar()
    act(() => {
      useAppStore.setState({
        updateStatus: { state: 'downloading', version: '2.1.0', percent: 64 },
        checkAgentCliUpdatesOnOpen: vi.fn().mockResolvedValue(undefined),
        forceCheckAgentCliUpdates: vi.fn().mockResolvedValue(undefined)
      })
    })
    const button = container.querySelector<HTMLButtonElement>('[data-sidebar-update-icon]')
    expect(button).not.toBeNull()
    expect(container.querySelector('[data-sidebar-update-percent]')?.textContent).toBe('64%')
    act(() => {
      button?.click()
    })
    expect(document.querySelector('[data-sidebar-settings-menu]')).toBeNull()
    const quiet = container.querySelector<HTMLElement>('[data-sidebar-update-icon]')
    expect(quiet?.getAttribute('data-update-state')).toBe('quiet')
    expect(quiet?.querySelector('.animate-spin')).toBeNull()
    expect(quiet?.querySelector('[data-sidebar-update-percent]')).toBeNull()
    expect(quiet?.textContent).not.toContain('64%')
    expect(container.querySelector('[data-sidebar-update-percent]')).toBeNull()
  })

  it('places quota rings on the left and 35% update progress on the right in a single non-wrapping top row', () => {
    const { container } = renderToolbar()
    act(() => {
      useAppStore.setState({
        updateStatus: { state: 'downloading', version: '2.1.0', percent: 35 }
      })
    })
    const statusRow = container.querySelector<HTMLElement>('[data-sidebar-status-row]')!
    expect(statusRow.classList.contains('flex-nowrap')).toBe(true)
    expect(statusRow.className).toContain('justify-between')
    const switcher = screen.getByTestId('account-switcher')
    const updateBtn = container.querySelector<HTMLElement>('[data-sidebar-update-icon]')!
    expect(statusRow.firstElementChild).toBe(switcher)
    expect(statusRow.lastElementChild).toBe(updateBtn)
    expect(updateBtn.className).toContain('ml-auto')
    expect(updateBtn.className).toContain('shrink-0')
    expect(updateBtn.className).toContain('tabular-nums')
    expect(updateBtn.textContent).toContain('35%')
  })

  it('defaults sidebarWidth to 256 with a hard 256px minimum while preserving custom widths', () => {
    expect(DEFAULT_LEFT_SIDEBAR_WIDTH).toBe(256)
    expect(MIN_LEFT_SIDEBAR_WIDTH).toBe(256)
    expect(useAppStore.getState().sidebarWidth).toBe(256)

    // Dragging far left clamps at the hard minimum instead of revealing clipped header/footer controls.
    expect(clampSidebarResizeWidth(180, MIN_LEFT_SIDEBAR_WIDTH, 500)).toBe(256)
    expect(
      getNextSidebarResizeWidth({
        clientX: 120,
        startX: 300,
        startWidth: 320,
        deltaSign: 1,
        minWidth: MIN_LEFT_SIDEBAR_WIDTH,
        maxWidth: 500
      })
    ).toBe(256)
    expect(sanitizePersistedSidebarWidth(180, 256, 500)).toBe(256)
    act(() => {
      useAppStore.getState().setSidebarWidth(120)
    })
    expect(useAppStore.getState().sidebarWidth).toBe(256)
    act(() => {
      useAppStore.getState().setSidebarWidth(900)
    })
    expect(useAppStore.getState().sidebarWidth).toBe(500)

    const defaults = getDefaultPersistedState('/tmp/tavro-home')
    expect(defaults.ui.sidebarWidth).toBe(256)

    // Unmigrated profile with legacy default 280 -> migrates to 256.
    let saved = false
    const legacyDefault = normalizeLoadedUiState(
      {
        ...defaults,
        ui: {
          ...defaults.ui,
          sidebarWidth: LEGACY_DEFAULT_LEFT_SIDEBAR_WIDTH,
          _compactSidebarWidthMigrated: undefined
        }
      },
      defaults,
      defaults.onboarding,
      false,
      false,
      () => {
        saved = true
      }
    )
    expect(legacyDefault.sidebarWidth).toBe(256)
    expect(legacyDefault._compactSidebarWidthMigrated).toBe(true)
    expect(saved).toBe(true)

    // Unmigrated profile with user-customized width (310) -> preserves 310.
    const customWidth = normalizeLoadedUiState(
      {
        ...defaults,
        ui: {
          ...defaults.ui,
          sidebarWidth: 310,
          _compactSidebarWidthMigrated: undefined
        }
      },
      defaults,
      defaults.onboarding,
      false,
      false,
      () => {}
    )
    expect(customWidth.sidebarWidth).toBe(310)
    expect(customWidth._compactSidebarWidthMigrated).toBe(true)

    // Already migrated profile where user later chose 280 -> preserves 280.
    const deliberately280 = normalizeLoadedUiState(
      {
        ...defaults,
        ui: {
          ...defaults.ui,
          sidebarWidth: 280,
          _compactSidebarWidthMigrated: true
        }
      },
      defaults,
      defaults.onboarding,
      false,
      false,
      () => {}
    )
    expect(deliberately280.sidebarWidth).toBe(280)
  })
})
