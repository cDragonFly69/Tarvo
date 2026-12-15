// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
  StatusBarVisibilityMenu: () => <div role="menu" aria-label="Status bar items" />
}))

vi.mock('./plugins/PluginStatusBarItems', () => ({ PluginStatusBarItems: () => null }))
vi.mock('./CaffeinateStatusSegment', () => ({
  CaffeinateStatusSegment: () => (
    <button type="button" aria-label="Awake status">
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
  it('renders docked bottom status controls and opens the visibility menu on right-click', () => {
    const { container } = render(<StatusBarSurface floatingTerminalOpen={false} />)
    const bar = container.querySelector<HTMLElement>('[data-tavro-status-bar]')
    expect(bar).not.toBeNull()
    expect(bar?.getAttribute('data-status-bar-placement')).toBe('bottom')
    expect(bar?.hasAttribute('data-status-bar-floating')).toBe(false)
    expect(screen.getByRole('button', { name: 'Awake status' })).toBeTruthy()
    expect(screen.getByRole('menu', { name: 'Status bar items' })).toBeTruthy()

    fireEvent.contextMenu(screen.getByRole('menu', { name: 'Status bar items' }))
    expect(controllerSpies.setMenuOpen).toHaveBeenCalledWith(true)
    expect(controllerSpies.setMenuPoint).toHaveBeenCalledTimes(1)
  })

  it('keeps the floating pill distinguishable from the docked bottom footer', () => {
    const { container } = render(<StatusBarSurface floatingTerminalOpen={false} floating />)
    const bar = container.querySelector<HTMLElement>('[data-tavro-status-bar]')
    expect(bar?.getAttribute('data-status-bar-placement')).toBe('bottom')
    expect(bar?.hasAttribute('data-status-bar-floating')).toBe(true)
    expect(screen.getByRole('button', { name: 'Awake status' })).toBeTruthy()
  })
})
