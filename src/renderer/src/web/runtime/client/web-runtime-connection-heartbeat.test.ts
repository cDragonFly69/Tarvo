// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getWindowEngaged } from '@/lib/window-activity/window-engagement'
import { WebRuntimeConnectionHeartbeat } from './web-runtime-connection-heartbeat'

const ORIGINAL_HAS_FOCUS = document.hasFocus

function setDocumentFocus(focused: boolean): void {
  Object.defineProperty(document, 'hasFocus', {
    configurable: true,
    writable: true,
    value: () => focused
  })
}

afterEach(() => {
  Object.defineProperty(document, 'hasFocus', {
    configurable: true,
    writable: true,
    value: ORIGINAL_HAS_FOCUS
  })
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('web runtime connection heartbeat', () => {
  it('stays active while the window is visible but unfocused', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('WebSocket', { OPEN: 1 })
    setDocumentFocus(false)
    const socket = { readyState: 1, close: vi.fn() }
    let now = 0
    const sendProbe = vi.fn(() => true)
    const heartbeat = new WebRuntimeConnectionHeartbeat({
      now: () => now,
      isDocumentVisible: () => document.visibilityState === 'visible',
      isConnected: () => true,
      getSocket: () => socket as unknown as WebSocket,
      sendProbe,
      handleDeadSocket: vi.fn()
    })
    heartbeat.start()
    window.dispatchEvent(new Event('blur'))
    await Promise.resolve()
    expect(getWindowEngaged()).toBe(false)

    for (let step = 1; step <= 3; step += 1) {
      now = step * 10_000
      vi.advanceTimersByTime(10_000)
    }
    expect(sendProbe).toHaveBeenCalledTimes(1)
    expect(socket.close).not.toHaveBeenCalled()
    heartbeat.clear()
  })
})
