// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../store/index', () => ({
  useAppStore: {
    getState: () => ({
      workspaceSessionReady: true,
      hydrationSucceeded: true,
      terminalStartupRestorationReady: true,
      activeWorktreeId: 'repo::/workspace',
      activeTabId: 'tab-1',
      activeTabType: 'terminal'
    }),
    subscribe: () => () => {}
  }
}))

vi.mock('../diagnostics/typing-latency/renderer-long-tasks', () => ({
  observeRendererLongTasks: () => ({
    source: 'unavailable',
    tasks: [],
    droppedTasks: 0,
    incompleteBefore: 0,
    flush: () => {},
    dispose: () => {}
  })
}))

import { useStartupTimeToTypeMetrics } from './use-startup-time-to-type-metrics'

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(
    () => [{ x: 0, y: 0, width: 100, height: 20 }] as unknown as DOMRectList
  )
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      app: {
        startupDiagnosticsEnabled: true,
        startupDiagnostic: vi.fn(() => Promise.resolve()),
        rendererInputReady: vi.fn(() => Promise.resolve())
      }
    }
  })
  const tab = document.createElement('div')
  tab.setAttribute('data-terminal-tab-id', 'tab-1')
  const xterm = document.createElement('div')
  xterm.className = 'xterm'
  const helper = document.createElement('textarea')
  helper.className = 'xterm-helper-textarea'
  xterm.append(helper)
  tab.append(xterm)
  document.body.append(tab)
})

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('startup time-to-type metrics hook cleanup', () => {
  it('removes the focusin capture listener once both phases settle', async () => {
    const addSpy = vi.spyOn(document, 'addEventListener')
    const removeSpy = vi.spyOn(document, 'removeEventListener')
    const { unmount } = renderHook(() => useStartupTimeToTypeMetrics())

    await waitFor(() => {
      expect(
        removeSpy.mock.calls.some(([type, , capture]) => type === 'focusin' && capture === true)
      ).toBe(true)
    })
    expect(addSpy).toHaveBeenCalledWith('focusin', expect.any(Function), true)
    act(() => {
      unmount()
    })
  })
})
