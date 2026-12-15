// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/startup/startup-time-to-type-readiness', () => ({
  findPrimaryTypingInput: () => null
}))
vi.mock('@/startup/use-renderer-input-ready-signal', () => ({
  notifyRendererInputReadyOnce: vi.fn()
}))

import {
  STARTUP_INPUT_PRIORITY_FALLBACK_MS,
  useStartupInputPriorityHold
} from './use-startup-input-priority-hold'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('startup input priority fallback', () => {
  it('keeps the original fallback deadline when the active tab type changes', () => {
    const { result, rerender, unmount } = renderHook(
      ({ activeTabType }) => useStartupInputPriorityHold(true, activeTabType),
      { initialProps: { activeTabType: 'terminal' } }
    )
    expect(result.current).toBe(true)
    act(() => {
      vi.advanceTimersByTime(STARTUP_INPUT_PRIORITY_FALLBACK_MS - 500)
    })
    rerender({ activeTabType: 'agent-session' })
    expect(result.current).toBe(true)
    act(() => {
      vi.advanceTimersByTime(499)
    })
    expect(result.current).toBe(true)
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current).toBe(false)
    unmount()
  })
})
