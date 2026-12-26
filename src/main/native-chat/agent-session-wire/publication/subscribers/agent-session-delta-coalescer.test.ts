import { expect, it, vi } from 'vitest'
import { createAgentSessionDeltaCoalescer } from './agent-session-delta-coalescer'

it('flushes the first delta immediately at 0ms and coalesces subsequent deltas', () => {
  vi.useFakeTimers()
  const emitted: { key: string; text: string }[] = []
  const coalescer = createAgentSessionDeltaCoalescer({
    windowMs: 60,
    emit: (key, text) => {
      emitted.push({ key, text })
      return true
    }
  })

  coalescer.append('reply-1', 'Hello')
  expect(emitted).toEqual([{ key: 'reply-1', text: 'Hello' }])

  coalescer.append('reply-1', ' world')
  coalescer.append('reply-1', '!')
  expect(emitted).toHaveLength(1)

  vi.advanceTimersByTime(60)
  expect(emitted).toEqual([
    { key: 'reply-1', text: 'Hello' },
    { key: 'reply-1', text: 'Hello world!' }
  ])
  coalescer.dispose()
  vi.useRealTimers()
})

it('retries on the coalescing window when first-delta emit reports backpressure', () => {
  vi.useFakeTimers()
  let refuse = true
  const emitted: string[] = []
  const coalescer = createAgentSessionDeltaCoalescer({
    windowMs: 60,
    emit: (_key, text) => {
      if (refuse) {
        return false
      }
      emitted.push(text)
      return true
    }
  })

  coalescer.append('reply-1', 'Hi')
  expect(emitted).toEqual([])
  refuse = false
  vi.advanceTimersByTime(60)
  expect(emitted).toEqual(['Hi'])
  coalescer.dispose()
  vi.useRealTimers()
})
