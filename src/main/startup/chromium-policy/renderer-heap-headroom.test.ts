import { beforeEach, describe, expect, it, vi } from 'vitest'

const commandLine = vi.hoisted(() => ({
  existing: '',
  appendSwitch: vi.fn()
}))

vi.mock('electron', () => ({
  app: {
    commandLine: {
      getSwitchValue: (name: string) => (name === 'js-flags' ? commandLine.existing : ''),
      appendSwitch: commandLine.appendSwitch
    }
  }
}))

import { computeRendererHeapCeilingMb, enableRendererHeapHeadroom } from './renderer-heap-headroom'

const GIB = 1024 ** 3

beforeEach(() => {
  commandLine.existing = ''
  commandLine.appendSwitch.mockClear()
})

describe('renderer heap headroom', () => {
  it('keeps Chromium defaults on low-RAM hosts and scales within the tighter cap', () => {
    expect(computeRendererHeapCeilingMb(4 * GIB)).toBeNull()
    expect(computeRendererHeapCeilingMb(8 * GIB)).toBe(2560)
    expect(computeRendererHeapCeilingMb(10 * GIB)).toBe(3072)
    expect(computeRendererHeapCeilingMb(36 * GIB)).toBe(3072)
    expect(computeRendererHeapCeilingMb(36 * GIB, 'default')).toBeNull()
    expect(computeRendererHeapCeilingMb(36 * GIB, '1500')).toBe(1500)
  })

  it('adds both old-space and young-space flags without duplicating explicit ones', () => {
    enableRendererHeapHeadroom({ totalMemoryBytes: 36 * GIB, env: {} })
    expect(commandLine.appendSwitch).toHaveBeenCalledWith(
      'js-flags',
      '--max-old-space-size=3072 --max-semi-space-size=8'
    )

    commandLine.appendSwitch.mockClear()
    commandLine.existing = '--max-old-space-size=2048'
    enableRendererHeapHeadroom({ totalMemoryBytes: 36 * GIB, env: {} })
    expect(commandLine.appendSwitch).toHaveBeenCalledWith(
      'js-flags',
      '--max-old-space-size=2048 --max-semi-space-size=8'
    )

    commandLine.appendSwitch.mockClear()
    commandLine.existing = '--max-old-space-size=2048 --max-semi-space-size=4'
    enableRendererHeapHeadroom({ totalMemoryBytes: 36 * GIB, env: {} })
    expect(commandLine.appendSwitch).not.toHaveBeenCalled()
  })
})
