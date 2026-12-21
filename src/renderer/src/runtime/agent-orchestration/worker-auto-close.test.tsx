// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { setLocalRuntimeCapabilitiesForTests } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import { ORCHESTRATION_WORKER_KEEP_OPEN_RUNTIME_CAPABILITY } from '../../../../shared/orchestration/orchestration-runtime-capabilities'
import { installWindowEngagement } from '@/lib/window-activity/window-engagement'
import { useWorkerAutoClose } from './worker-auto-close'

const callRuntimeRpc = vi.hoisted(() => vi.fn())
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc }))

const PANE = 'pane-worker'
const CLOSES_AT = '2026-12-21T12:02:00.000Z'
const ORIGINAL_HAS_FOCUS = document.hasFocus
const ORIGINAL_VISIBILITY = document.visibilityState
let disposeEngagement: (() => void) | null = null

function setDocumentFocus(focused: boolean): void {
  Object.defineProperty(document, 'hasFocus', {
    configurable: true,
    writable: true,
    value: () => focused
  })
}

function setDocumentVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-21T12:00:00.000Z'))
  setLocalRuntimeCapabilitiesForTests([ORCHESTRATION_WORKER_KEEP_OPEN_RUNTIME_CAPABILITY])
  callRuntimeRpc.mockReset()
  callRuntimeRpc.mockResolvedValue({ autoClose: { kept: false, closesAt: CLOSES_AT } })
  useAppStore.setState({
    unifiedTabsByWorktree: {},
    runtimeAgentOrchestrationByPaneKey: {
      [PANE]: { taskId: 'task-1', dispatchId: 'dispatch-1', dispatchStatus: 'completed' }
    },
    remoteAgentOrchestrationByHost: {}
  })
})

afterEach(() => {
  cleanup()
  disposeEngagement?.()
  disposeEngagement = null
  setLocalRuntimeCapabilitiesForTests(null)
  Object.defineProperty(document, 'hasFocus', {
    configurable: true,
    writable: true,
    value: ORIGINAL_HAS_FOCUS
  })
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => ORIGINAL_VISIBILITY
  })
  vi.useRealTimers()
})

describe('useWorkerAutoClose window visibility', () => {
  it('polls and ticks while the window is visible but unfocused', async () => {
    setDocumentFocus(false)
    disposeEngagement = installWindowEngagement()
    window.dispatchEvent(new Event('blur'))
    await Promise.resolve()

    const { result } = renderHook(() =>
      useWorkerAutoClose({ kind: 'local' }, { paneKey: PANE }, PANE, true)
    )
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(callRuntimeRpc).toHaveBeenCalledWith(
      { kind: 'local' },
      'orchestration.workerAutoClose',
      { paneKey: PANE },
      expect.anything()
    )
    expect(result.current.state).toEqual({ kept: false, closesAt: CLOSES_AT })

    const before = result.current.nowMs
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
    })
    expect(result.current.nowMs).toBe(before + 1_000)
  })

  it('stops polling while the document is hidden', async () => {
    setDocumentVisibility('hidden')
    disposeEngagement = installWindowEngagement()

    renderHook(() => useWorkerAutoClose({ kind: 'local' }, { paneKey: PANE }, PANE, true))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(callRuntimeRpc).not.toHaveBeenCalled()
  })
})
