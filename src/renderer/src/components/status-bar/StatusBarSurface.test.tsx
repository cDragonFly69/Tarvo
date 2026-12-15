// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const controllerSpies = vi.hoisted(() => ({
  setMenuOpen: vi.fn(),
  setMenuPoint: vi.fn()
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => fallback ?? key })
}))

vi.mock('./composition/use-status-bar-controller', () => ({
  useStatusBarController: () => ({
    petEnabled: false,
    setMenuOpen: controllerSpies.setMenuOpen,
    setMenuPoint: controllerSpies.setMenuPoint,
    showGitBlame: false,
    showPorts: false,
    showResourceUsage: false,
    showSsh: false
  })
}))

vi.mock('./composition/StatusBarVisibilityMenu', () => ({
  StatusBarVisibilityMenu: () => <div data-testid="status-bar-menu" />
}))

vi.mock('./plugins/PluginStatusBarItems', () => ({ PluginStatusBarItems: () => null }))
vi.mock('./CaffeinateStatusSegment', () => ({
  CaffeinateStatusSegment: () => (
    <button type="button" data-testid="awake-segment">
      awake
    </button>
  )
}))
vi.mock('./updates/RemoteServerUpdateStatusSegment', () => ({
  RemoteServerUpdateStatusSegment: () => null
}))
vi.mock('./updates/SkillUpdateStatusSegment', () => ({ SkillUpdateStatusSegment: () => null }))
vi.mock('./NativeChatResumeStatusSegment', () => ({ NativeChatResumeStatusSegment: () => null }))
vi.mock('./GitBlameStatusSegment', () => ({ GitBlameStatusSegment: () => null }))

import { StatusBarSurface } from './StatusBarSurface'

afterEach(() => {
  cleanup()
  controllerSpies.setMenuOpen.mockReset()
  controllerSpies.setMenuPoint.mockReset()
})

describe('StatusBarSurface bottom placement', () => {
  it('renders as a borderless transparent micro-icon footer while keeping the right-click menu', () => {
    const { container } = render(<StatusBarSurface floatingTerminalOpen={false} />)
    const bar = container.querySelector<HTMLElement>('[data-tavro-status-bar]')
    expect(bar).not.toBeNull()
    expect(bar?.getAttribute('data-status-bar-placement')).toBe('bottom')
    expect(bar?.className).toContain('bg-transparent')
    expect(bar?.className).not.toContain('border-t')
    expect(bar?.className).not.toContain('bg-[var(--bg-titlebar')
    expect(bar?.querySelector('[data-testid="awake-segment"]')).not.toBeNull()
    expect(bar?.querySelector('[data-testid="status-bar-menu"]')).not.toBeNull()

    fireEvent.contextMenu(bar!)
    expect(controllerSpies.setMenuOpen).toHaveBeenCalledWith(true)
    expect(controllerSpies.setMenuPoint).toHaveBeenCalledTimes(1)
  })
})
