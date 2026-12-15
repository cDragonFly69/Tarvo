// @vitest-environment happy-dom

import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import {
  DEFAULT_LEFT_SIDEBAR_WIDTH,
  LEGACY_DEFAULT_LEFT_SIDEBAR_WIDTH,
  getDefaultPersistedState
} from '../../../../../shared/tavro-profiles/constants'
import { normalizeLoadedUiState } from '../../../../../main/persistence/loading-store/profile-loading/normalize-loaded-ui-state'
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
      <SidebarToolbar workspaceBoardOpen={false} onWorkspaceBoardToggle={() => {}} />
    </TooltipProvider>
  )
}

describe('SidebarToolbar layout & sidebar width defaults', () => {
  it('renders a single-row footer with account switcher, update center, and workspace board', () => {
    const { container } = renderToolbar()

    const switcher = screen.getByTestId('account-switcher')
    const row = switcher.parentElement as HTMLElement
    expect(row.className).toContain('flex items-center gap-1 px-2 py-1.5')

    const updateButton = row.querySelector<HTMLElement>('[data-app-rail-update-center]')
    expect(updateButton).not.toBeNull()
    expect(updateButton?.getAttribute('data-update-state')).toBe('idle')
    expect(updateButton?.parentElement?.className).toContain('flex shrink-0 items-center gap-0.5')

    const boardButton = screen.getByRole('button', { name: 'Workspace board' })
    expect(row.contains(boardButton)).toBe(true)
    expect(updateButton?.parentElement?.contains(boardButton)).toBe(true)

    // Old two-row footer slots and their settings/scroll controls are gone.
    expect(container.querySelector('[data-sidebar-toolbar-left]')).toBeNull()
    expect(container.querySelector('[data-sidebar-toolbar-right]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Tools & pages' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Reveal current/ })).toBeNull()
  })

  it('reflects available, downloading, and ready-to-restart update states on the right button', () => {
    const { container } = renderToolbar()
    const getUpdateBtn = () => container.querySelector<HTMLElement>('[data-app-rail-update-center]')

    act(() => {
      useAppStore.setState({
        updateStatus: { state: 'available', version: '2.1.0', changelog: null }
      })
    })
    expect(getUpdateBtn()?.getAttribute('data-update-state')).toBe('available')
    expect(getUpdateBtn()?.getAttribute('data-update-count')).toBe('1')

    act(() => {
      useAppStore.setState({
        updateStatus: { state: 'downloading', version: '2.1.0', percent: 42 }
      })
    })
    expect(getUpdateBtn()?.getAttribute('data-update-state')).toBe('downloading')
    expect(getUpdateBtn()?.textContent).toContain('42%')

    act(() => {
      useAppStore.setState({
        updateStatus: { state: 'downloaded', version: '2.1.0' }
      })
    })
    expect(getUpdateBtn()?.getAttribute('data-update-state')).toBe('ready')
  })

  it('defaults sidebarWidth to 256 and smoothly migrates legacy 280 without overriding custom widths', () => {
    expect(DEFAULT_LEFT_SIDEBAR_WIDTH).toBe(256)
    expect(useAppStore.getState().sidebarWidth).toBe(256)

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
