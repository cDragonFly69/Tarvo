// @vitest-environment happy-dom

import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'

const storeState = vi.hoisted(() => ({
  tabsByWorktree: {} as Record<string, unknown[]>,
  unreadTerminalTabs: {},
  unreadAgentCompletionPanes: {},
  updateSettings: vi.fn()
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({})
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (key: string, fallback?: string) => fallback ?? key
}))

vi.mock('@/lib/keyboard/useShortcutLabel', () => ({
  useShortcutLabel: () => 'Ctrl+Shift+F'
}))

vi.mock('@/store/index', () => {
  const useAppStore = (selector: (state: typeof storeState) => unknown) => selector(storeState)
  return {
    useAppStore: Object.assign(useAppStore, {
      getState: () => ({ recordFeatureInteraction: vi.fn() })
    })
  }
})

import { FloatingTerminalToggleButton } from './FloatingTerminalToggleButton'
import {
  FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEY,
  LEGACY_FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEYS,
  persistFloatingTerminalTriggerPosition
} from './floating-terminal-trigger-position'
import { resetFloatingTerminalPanelLayout } from '../geometry/floating-terminal-panel-layout-reset'

function setViewport(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
}

function renderButton(): void {
  render(
    <TooltipProvider>
      <FloatingTerminalToggleButton open={false} onToggle={() => {}} />
    </TooltipProvider>
  )
}

function launcherWrapper(): HTMLElement {
  const wrapper = document.querySelector<HTMLElement>('[data-floating-terminal-toggle].fixed')
  if (!wrapper) {
    throw new Error('Floating launcher wrapper not found')
  }
  return wrapper
}

beforeEach(() => {
  window.localStorage.clear()
  storeState.updateSettings.mockReset()
  setViewport(1280, 900)
})

afterEach(() => {
  cleanup()
})

describe('FloatingTerminalToggleButton docking', () => {
  it('renders tight to the bottom-right corner with light and dark surface classes', () => {
    renderButton()
    expect(screen.getByRole('button', { name: 'Show floating workspace' })).toBeTruthy()
    const wrapper = launcherWrapper()
    expect(wrapper.style.left).toBe('1232px')
    expect(wrapper.style.top).toBe('854px')
    const button = wrapper.querySelector('button')
    expect(button?.className).toContain('rounded-lg')
    expect(button?.className).toContain('bg-card')
    expect(button?.className).toContain('dark:bg-accent')
    expect(button?.className).toContain('size-10')
  })

  it('drops any pre-v3 persisted position and docks to the bottom-right corner', () => {
    const legacyPositions = [
      { anchorX: 'right', anchorY: 'bottom', offsetX: 24, offsetY: 72 },
      { anchorX: 'right', anchorY: 'bottom', offsetX: 12, offsetY: 140 },
      { left: 1220, top: 760 }
    ]
    for (const legacy of legacyPositions) {
      window.localStorage.setItem(
        LEGACY_FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEYS[0],
        JSON.stringify(legacy)
      )
      renderButton()
      expect(launcherWrapper().style.left).toBe('1232px')
      expect(launcherWrapper().style.top).toBe('854px')
      expect(
        window.localStorage.getItem(LEGACY_FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEYS[0])
      ).toBeNull()
      cleanup()
    }
  })

  it('resets a previously dragged spot back to the tight bottom-right corner', () => {
    persistFloatingTerminalTriggerPosition({
      anchorX: 'left',
      anchorY: 'top',
      offsetX: 120,
      offsetY: 140
    })
    renderButton()
    expect(launcherWrapper().style.left).toBe('120px')
    expect(launcherWrapper().style.top).toBe('140px')

    act(() => {
      resetFloatingTerminalPanelLayout()
    })

    expect(launcherWrapper().style.left).toBe('1232px')
    expect(launcherWrapper().style.top).toBe('854px')
    expect(window.localStorage.getItem(FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEY)).toBeNull()
  })
})
