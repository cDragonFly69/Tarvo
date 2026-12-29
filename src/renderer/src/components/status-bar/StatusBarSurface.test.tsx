// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, assert, describe, expect, it, vi } from 'vitest'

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
    showPorts: true,
    showResourceUsage: true,
    showSsh: true
  })
}))

vi.mock('./composition/StatusBarVisibilityMenu', () => ({
  StatusBarVisibilityMenu: () => <div role="menu" aria-label="Status bar items" />
}))

vi.mock('./plugins/PluginStatusBarItems', () => ({
  PluginStatusBarItems: () => <span>Optional plugin</span>
}))
vi.mock('./resources/ResourceUsageStatusSegment', () => ({
  ResourceUsageStatusSegment: () => <button type="button">Resources</button>
}))
vi.mock('./host-connections/PortsStatusSegment', () => ({
  PortsStatusSegment: () => <button type="button">Ports</button>
}))
vi.mock('./host-connections/SshStatusSegment', () => ({
  SshStatusSegment: () => <button type="button">Remote hosts</button>
}))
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
vi.mock('./clock/ClockStatusSegment', () => ({
  ClockStatusSegment: ({ className }: { className?: string }) => (
    <button type="button" data-status-bar-clock="" className={className} aria-label="Current time">
      12:00:00
    </button>
  )
}))

import { useFloatingTerminalTriggerKeepClearRects } from '@/components/floating-terminal/trigger/floating-terminal-trigger-keep-clear'
import { StatusBarSurface } from './StatusBarSurface'

function KeepClearProbe(): React.JSX.Element {
  const rects = useFloatingTerminalTriggerKeepClearRects()
  return <output data-keep-clear-count={rects.length}>{rects.length}</output>
}

afterEach(() => {
  cleanup()
  controllerSpies.setMenuOpen.mockReset()
  controllerSpies.setMenuPoint.mockReset()
})

describe('StatusBarSurface bottom placement', () => {
  it('pins all four controls to the left outside the optional scroll strip at minimum width', async () => {
    render(
      <div style={{ width: 300 }}>
        <StatusBarSurface floatingTerminalOpen={false} />
      </div>
    )
    const remote = await screen.findByRole('button', { name: 'Remote hosts' })
    const group = remote.parentElement
    assert.isNotNull(group)
    expect(group.classList.contains('justify-start')).toBe(true)
    expect(group.classList.contains('flex-wrap')).toBe(false)
    expect(group.classList.contains('shrink-0')).toBe(true)
    expect(
      group.closest('[data-tavro-status-bar]')?.classList.contains('workspace-bottom-row')
    ).toBe(true)
    expect(group.contains(screen.getByText('Optional plugin'))).toBe(false)
    expect([...group.querySelectorAll('button')]).toEqual([
      screen.getByRole('button', { name: 'Awake status' }),
      screen.getByRole('button', { name: 'Resources' }),
      screen.getByRole('button', { name: 'Ports' }),
      remote
    ])
    expect(screen.getByText('Optional plugin').closest('.overflow-x-auto')).not.toBeNull()
    const clockSlot = screen.getByRole('button', { name: 'Current time' }).parentElement
    assert.isNotNull(clockSlot)
    expect(clockSlot.classList.contains('@container/clock')).toBe(true)
    expect(clockSlot.classList.contains('flex-1')).toBe(true)
    expect(clockSlot.classList.contains('min-w-[10ch]')).toBe(true)
  })

  it('renders docked bottom status controls and opens the visibility menu on right-click', () => {
    const { container } = render(<StatusBarSurface floatingTerminalOpen={false} />)
    const bar = container.querySelector<HTMLElement>('[data-tavro-status-bar]')
    expect(bar).not.toBeNull()
    expect(bar?.getAttribute('data-status-bar-placement')).toBe('bottom')
    expect(bar?.classList.contains('mb-1')).toBe(true)
    expect(bar?.hasAttribute('data-status-bar-floating')).toBe(false)
    expect(bar?.className).toContain('pr-14')
    expect(screen.getByRole('button', { name: 'Awake status' })).toBeTruthy()
    expect(screen.getByRole('menu', { name: 'Status bar items' })).toBeTruthy()

    fireEvent.contextMenu(screen.getByRole('menu', { name: 'Status bar items' }))
    expect(controllerSpies.setMenuOpen).toHaveBeenCalledWith(true)
    expect(controllerSpies.setMenuPoint).toHaveBeenCalledTimes(1)
  })

  it('reserves right-side room for the floating launcher without registering keep-clear rects', () => {
    const rect = {
      x: 0,
      y: 847,
      left: 0,
      top: 847,
      right: 1280,
      bottom: 900,
      width: 1280,
      height: 53,
      toJSON: () => ({})
    }
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect)
    try {
      const { container } = render(
        <>
          <StatusBarSurface floatingTerminalOpen={false} placement="bottom" />
          <KeepClearProbe />
        </>
      )
      const bar = container.querySelector<HTMLElement>('[data-tavro-status-bar]')
      expect(bar?.className).toContain('pr-14')
      expect(
        container.querySelector('[data-keep-clear-count]')?.getAttribute('data-keep-clear-count')
      ).toBe('0')
    } finally {
      spy.mockRestore()
    }
  })

  it('keeps the floating pill distinguishable from the docked bottom footer', () => {
    const { container } = render(<StatusBarSurface floatingTerminalOpen={false} floating />)
    const bar = container.querySelector<HTMLElement>('[data-tavro-status-bar]')
    expect(bar?.getAttribute('data-status-bar-placement')).toBe('bottom')
    expect(bar?.hasAttribute('data-status-bar-floating')).toBe(true)
    expect(screen.getByRole('button', { name: 'Awake status' }).closest('.ml-auto')).not.toBeNull()
  })

  it('marks the clock wrapper as no-drag when placed in the top bar', () => {
    const html = renderToStaticMarkup(
      <StatusBarSurface floatingTerminalOpen={false} placement="top" />
    )
    expect(html).toMatch(
      /style="[^"]*-webkit-app-region:no-drag[^"]*"[^>]*><button[^>]*data-status-bar-clock=/
    )
  })
})
