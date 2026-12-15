// @vitest-environment happy-dom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { useAgentCliUpdateCenterState } from './use-agent-cli-update-center-state'

const { callRuntimeRpc } = vi.hoisted(() => ({ callRuntimeRpc: vi.fn() }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc }))
vi.mock('@/runtime/rpc/subscriptions/runtime-rpc-subscribe', () => ({
  subscribeRuntimeRpc: () => new Promise(() => {})
}))

function installUpdaterApi() {
  const updater = {
    getVersion: vi.fn().mockResolvedValue('1.4.217'),
    check: vi.fn().mockResolvedValue(undefined),
    download: vi.fn().mockResolvedValue(undefined),
    quitAndInstall: vi.fn().mockResolvedValue(undefined)
  }
  Object.assign(window, { api: { preflight: {}, updater } })
  return updater
}

beforeEach(() => {
  callRuntimeRpc.mockReset()
  installUpdaterApi()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('useAgentCliUpdateCenterState', () => {
  it('surfaces a forced CLI check failure from the real store instead of swallowing it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    callRuntimeRpc.mockRejectedValue(new Error('cli rpc down'))
    const { result } = renderHook(() =>
      useAgentCliUpdateCenterState(true, { forceCheckOnOpen: true })
    )

    await waitFor(() => expect(result.current.checkError).toContain('cli rpc down'))
    expect(result.current.checking).toBe(true)
    await waitFor(() => expect(result.current.checking).toBe(false))
  })

  it('ignores a stale request when the dialog closes and reopens before it settles', async () => {
    let rejectFirst!: (reason?: unknown) => void
    const first = new Promise<void>((_, reject) => {
      rejectFirst = reject
    })
    let resolveSecond!: () => void
    const second = new Promise<void>((resolve) => {
      resolveSecond = resolve
    })
    const runCheck = vi
      .fn<() => Promise<void>>()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second)
    useAppStore.setState({
      forceCheckAgentCliUpdates: runCheck,
      checkAgentCliUpdatesOnOpen: runCheck
    } as never)

    vi.useFakeTimers()
    const { result, rerender } = renderHook(
      ({ open }: { open: boolean }) =>
        useAgentCliUpdateCenterState(open, { forceCheckOnOpen: true }),
      { initialProps: { open: true } }
    )
    await act(async () => {
      await Promise.resolve()
    })
    expect(runCheck).toHaveBeenCalledTimes(1)
    expect(result.current.checking).toBe(true)

    rerender({ open: false })
    rerender({ open: true })
    expect(runCheck).toHaveBeenCalledTimes(2)
    expect(result.current.checking).toBe(true)

    // The first request settling late must not clear the new request's checking or write its error.
    await act(async () => {
      rejectFirst(new Error('stale failure'))
      await vi.advanceTimersByTimeAsync(400)
    })
    expect(result.current.checking).toBe(true)
    expect(result.current.checkError).toBeNull()

    await act(async () => {
      resolveSecond()
      await vi.advanceTimersByTimeAsync(400)
    })
    expect(result.current.checking).toBe(false)
    expect(result.current.checkError).toBeNull()
  })
})
