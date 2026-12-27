// @vitest-environment happy-dom
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'

const { callStructuredAgentSessionMock } = vi.hoisted(() => ({
  callStructuredAgentSessionMock: vi.fn()
}))

vi.mock('@/runtime/native-chat/requests/structured-agent-session-call', () => ({
  callStructuredAgentSession: callStructuredAgentSessionMock
}))

import {
  resetComposerPrewarmThrottleForTests,
  useNativeChatComposerPrewarm
} from './use-native-chat-composer-prewarm'

function Harness(props: {
  sessionId?: string
  runtimeEnvironmentId?: string | null
  sessionPending?: boolean
  isVisible?: boolean
  enabled?: boolean
  readPrewarmOptions?: () => Readonly<Record<string, string>> | undefined
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  useNativeChatComposerPrewarm(
    props.sessionId
      ? {
          sessionId: props.sessionId,
          runtimeEnvironmentId: props.runtimeEnvironmentId ?? null,
          sessionPending: props.sessionPending,
          isVisible: props.isVisible,
          readPrewarmOptions: props.readPrewarmOptions
        }
      : undefined,
    props.enabled ?? true,
    rootRef
  )
  return (
    <div ref={rootRef}>
      <textarea aria-label="composer" />
    </div>
  )
}

describe('useNativeChatComposerPrewarm', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(100_000)
    resetComposerPrewarmThrottleForTests()
    callStructuredAgentSessionMock.mockReset()
    callStructuredAgentSessionMock.mockResolvedValue({ status: 'started' })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('forwards current send options on mount and re-prewarms mounted tabs on focus after throttle', async () => {
    const view = render(
      <Harness
        sessionId="sess-existing"
        readPrewarmOptions={() => ({ model: 'claude-sonnet-4-6', effort: 'high' })}
      />
    )
    expect(callStructuredAgentSessionMock).toHaveBeenCalledTimes(1)
    expect(callStructuredAgentSessionMock).toHaveBeenLastCalledWith(
      { kind: 'local' },
      'agentSession.prewarm',
      {
        sessionId: 'sess-existing',
        options: { model: 'claude-sonnet-4-6', effort: 'high' }
      }
    )

    const textarea = view.getByLabelText('composer')
    fireEvent.focusIn(textarea)
    expect(callStructuredAgentSessionMock).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(16_000)
    fireEvent.focusIn(textarea)
    expect(callStructuredAgentSessionMock).toHaveBeenCalledTimes(2)
  })

  it('clears client throttle when the host skips prewarm due to busy concurrency', async () => {
    callStructuredAgentSessionMock.mockResolvedValueOnce({ status: 'skipped', reason: 'busy' })
    const view = render(<Harness sessionId="sess-busy" />)
    expect(callStructuredAgentSessionMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await Promise.resolve()
    })

    const textarea = view.getByLabelText('composer')
    fireEvent.keyDown(textarea, { key: 'a' })
    expect(callStructuredAgentSessionMock).toHaveBeenCalledTimes(2)
  })

  it('skips synthetic bot-group session ids and defers hidden panes until visible', () => {
    render(<Harness sessionId="bot-group:room-1" />)
    expect(callStructuredAgentSessionMock).not.toHaveBeenCalled()

    const view = render(<Harness sessionId="sess-hidden" isVisible={false} />)
    expect(callStructuredAgentSessionMock).not.toHaveBeenCalled()

    view.rerender(<Harness sessionId="sess-hidden" isVisible />)
    expect(callStructuredAgentSessionMock).toHaveBeenCalledTimes(1)
  })
})
