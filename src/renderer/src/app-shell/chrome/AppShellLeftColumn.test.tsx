// @vitest-environment happy-dom
import { useEffect } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useAppStore } from '@/store/index'
import type { AppState } from '@/store/types'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import { AppShellLeftColumn } from './AppShellLeftColumn'
import { useAppChromeLayout } from './use-app-chrome-layout'

let mounts = 0

function ListProbe(): React.JSX.Element {
  useEffect(() => {
    mounts += 1
  }, [])
  return <div data-list-probe="" />
}

function Host(): React.JSX.Element {
  const layout = useAppChromeLayout()
  return (
    <AppShellLeftColumn
      layout={layout}
      titlebarLeftControls={<div />}
      rail={<div data-rail-probe="" />}
      list={<ListProbe />}
    />
  )
}

const initial = useAppStore.getState()

function setRail(on: boolean): void {
  useAppStore.setState({
    settings: {
      ...(initial.settings ?? getDefaultSettings('/fixture-home')),
      experimentalAppRail: on
    }
  })
}

function start(state: Partial<AppState>, railOn = true): HTMLElement {
  useAppStore.setState(state)
  setRail(railOn)
  const { container } = render(<Host />)
  return container
}

beforeEach(() => {
  mounts = 0
  useAppStore.setState(initial, true)
})
afterEach(() => {
  cleanup()
  useAppStore.setState(initial, true)
})

const ACTIVE_WORKSPACE: Partial<AppState> = { activeView: 'terminal', activeWorktreeId: 'wt-1' }

it.each([true, false])(
  'preserves the saved sidebar state (%s) across tools pages',
  (sidebarOpen) => {
    const container = start({ ...ACTIVE_WORKSPACE, sidebarOpen })
    const state = useAppStore.getState()
    for (const open of [state.openTaskPage, state.openAutomationsPage]) {
      act(() => open())
      expect(useAppStore.getState().sidebarOpen).toBe(sidebarOpen)
      expect(container.querySelector('[data-rail-probe]')).toBeNull()
      expect(container.querySelectorAll('[data-list-probe]')).toHaveLength(1)
    }
  }
)

it('keeps the list instance across rail flag flips while the header is mounted', () => {
  for (const state of [
    { ...ACTIVE_WORKSPACE, sidebarOpen: false },
    { ...ACTIVE_WORKSPACE, sidebarOpen: true },
    // The startup state: no workspace yet, the list at its default (open).
    { activeView: 'terminal' as const, activeWorktreeId: null, sidebarOpen: true }
  ]) {
    mounts = 0
    start(state, true)
    act(() => setRail(false))
    act(() => setRail(true))
    expect(mounts).toBe(1)
    cleanup()
    useAppStore.setState(initial, true)
  }
})
