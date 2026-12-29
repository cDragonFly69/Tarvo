// @vitest-environment happy-dom

import { act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

beforeEach(() => {
  vi.stubGlobal('window', Object.assign(window, { api: undefined }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('sidebar width defaults', () => {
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
