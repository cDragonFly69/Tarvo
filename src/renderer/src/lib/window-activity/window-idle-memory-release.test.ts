import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const engagement = vi.hoisted(() => ({
  engaged: true,
  listeners: new Set<() => void>()
}))
const releaseHiddenWebgl = vi.hoisted(() => vi.fn())

vi.mock('./window-engagement', () => ({
  getWindowEngaged: () => engagement.engaged,
  subscribeWindowEngaged: (listener: () => void) => {
    engagement.listeners.add(listener)
    return () => engagement.listeners.delete(listener)
  }
}))
vi.mock('@/lib/pane-manager/terminal-rendering/terminal-webgl-hidden-retention', () => ({
  releaseRetainedHiddenWebgl: releaseHiddenWebgl
}))

import {
  installWindowIdleMemoryRelease,
  WINDOW_IDLE_GL_RELEASE_MS
} from './window-idle-memory-release'

function setEngaged(engaged: boolean): void {
  engagement.engaged = engaged
  for (const listener of engagement.listeners) {
    listener()
  }
}

let dispose: (() => void) | null = null

beforeEach(() => {
  vi.useFakeTimers()
  engagement.engaged = true
  engagement.listeners.clear()
  releaseHiddenWebgl.mockClear()
  dispose = null
})

afterEach(() => {
  dispose?.()
  dispose = null
  vi.useRealTimers()
})

describe('window idle memory release', () => {
  it('releases retained hidden WebGL only after the inactive grace, and cancels on focus', () => {
    dispose = installWindowIdleMemoryRelease()
    vi.advanceTimersByTime(WINDOW_IDLE_GL_RELEASE_MS * 2)
    expect(releaseHiddenWebgl).not.toHaveBeenCalled()

    setEngaged(false)
    vi.advanceTimersByTime(WINDOW_IDLE_GL_RELEASE_MS - 1)
    expect(releaseHiddenWebgl).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(releaseHiddenWebgl).toHaveBeenCalledTimes(1)

    setEngaged(false)
    vi.advanceTimersByTime(WINDOW_IDLE_GL_RELEASE_MS - 1)
    setEngaged(true)
    vi.advanceTimersByTime(WINDOW_IDLE_GL_RELEASE_MS * 2)
    expect(releaseHiddenWebgl).toHaveBeenCalledTimes(1)
  })
})
