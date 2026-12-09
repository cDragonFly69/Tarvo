import { afterEach, describe, expect, it, vi } from 'vitest'
import { installUncaughtExceptionQuitGuard } from './main-process-error-guards'

describe('installUncaughtExceptionQuitGuard', () => {
  const before = process.listeners('uncaughtException')

  afterEach(() => {
    for (const listener of process.listeners('uncaughtException')) {
      if (!before.includes(listener)) {
        process.off('uncaughtException', listener)
      }
    }
  })

  it('does not quit main on transient ECONNRESET socket errors', () => {
    const quit = vi.fn()
    installUncaughtExceptionQuitGuard(quit)
    const added = process.listeners('uncaughtException').find((fn) => !before.includes(fn))
    expect(added).toBeDefined()

    const resetError = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })
    added?.(resetError, 'uncaughtException')
    expect(quit).not.toHaveBeenCalled()

    added?.(new Error('fatal bug'), 'uncaughtException')
    expect(quit).toHaveBeenCalledTimes(1)
  })
})
