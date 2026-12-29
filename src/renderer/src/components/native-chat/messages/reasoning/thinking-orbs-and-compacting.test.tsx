// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatRetryNoticeRow } from '../notices/NativeChatRetryNoticeRow'
import { NativeChatThinkingGlyph, ThinkingVisibleContext } from './NativeChatThinkingGlyph'
import { NativeChatTurnActivityLine } from './NativeChatTurnActivityLine'
import {
  resolveNativeChatLiveLineLook,
  resolveNativeChatToolRunLook
} from './native-chat-activity-phase'
import {
  THINKING_ORB_PERIODS,
  THINKING_ORB_VARIANTS,
  computeThinkingOrbDotMetrics,
  mountThinkingOrb,
  resolveThinkingOrbLookKey,
  isThinkingOrbState
} from './thinking-orbs-engine'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('thinking-orbs-engine 1:1 parity', () => {
  it('registers all 9 states and 23 state-variant looks with exact periods', () => {
    const states = Object.keys(THINKING_ORB_VARIANTS).filter(isThinkingOrbState)
    expect(states).toEqual([
      'idle',
      'working',
      'reasoning',
      'searching',
      'background',
      'retrying',
      'compacting',
      'waiting',
      'using'
    ])
    const allLooks = states.flatMap((state) =>
      THINKING_ORB_VARIANTS[state].map((variant) =>
        variant === 'default' ? state : `${state}-${variant}`
      )
    )
    expect(allLooks).toHaveLength(23)
    expect(Object.keys(THINKING_ORB_PERIODS)).toEqual(allLooks)
    expect(THINKING_ORB_PERIODS.compacting).toBe(10000)
    expect(THINKING_ORB_PERIODS.working).toBe(3000)
    expect(THINKING_ORB_PERIODS.reasoning).toBe(6500)
    expect(THINKING_ORB_PERIODS.retrying).toBe(13000)
  })

  it('resolves deprecated base state, unknown states, and invalid variants cleanly', () => {
    expect(resolveThinkingOrbLookKey('base')).toEqual({ state: 'idle', look: 'idle' })
    expect(resolveThinkingOrbLookKey('unknown')).toEqual({ state: 'idle', look: 'idle' })
    expect(resolveThinkingOrbLookKey('compacting', 'fuse')).toEqual({
      state: 'compacting',
      look: 'compacting-fuse'
    })
    expect(resolveThinkingOrbLookKey('compacting', 'nonexistent')).toEqual({
      state: 'compacting',
      look: 'compacting'
    })
  })

  it('matches thinkingorbs.com pixel dot count and radius formulas at 20px and 64px', () => {
    const working20 = computeThinkingOrbDotMetrics(20, 'working')
    expect(working20.dens).toBe(4)
    expect(working20.count).toBe(80)
    expect(working20.orbRadius).toBe(8)
    expect(working20.radius).toBeCloseTo((20 / 64) ** 0.6 * 0.72, 6)

    const background20 = computeThinkingOrbDotMetrics(20, 'background')
    expect(background20.dens).toBe(1)
    expect(background20.count).toBe(20)
    expect(background20.radius).toBeCloseTo((20 / 64) ** 0.6 * (0.72 * 2), 6)

    const using20 = computeThinkingOrbDotMetrics(20, 'using')
    expect(using20.dens).toBe(50)
    expect(using20.count).toBe(1000)

    const compacting64 = computeThinkingOrbDotMetrics(64, 'compacting')
    expect(compacting64.count).toBe(256)
    expect(compacting64.radius).toBeCloseTo(0.72, 6)
  })

  it('suspends rAF when hidden or paused and cleans up completely on destroy', () => {
    let nextRafId = 1
    const rafCallbacks = new Map<number, FrameRequestCallback>()
    const reqSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId++
      rafCallbacks.set(id, cb)
      return id
    })
    const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => {
      rafCallbacks.delete(id)
    })

    type OnIntersection = (entries: { isIntersecting: boolean }[]) => void
    let ioCallback!: OnIntersection
    const disconnectSpy = vi.fn()
    const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    class MockIO {
      constructor(cb: OnIntersection) {
        ioCallback = cb
      }
      observe() {}
      disconnect() {
        disconnectSpy()
      }
    }
    vi.stubGlobal('IntersectionObserver', MockIO)

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const orb = mountThinkingOrb(svg, { state: 'compacting', size: 20 })
    try {
      expect(svg.querySelectorAll('circle')).toHaveLength(80)
      expect(svg.getAttribute('viewBox')).toBe('0 0 20 20')
      expect(reqSpy).not.toHaveBeenCalled()

      const intersect = (isIntersecting: boolean) => ioCallback([{ isIntersecting }])
      intersect(true)
      expect(reqSpy).toHaveBeenCalledTimes(1)
      intersect(false)
      expect(rafCallbacks.size).toBe(0)
      intersect(true)
      expect(rafCallbacks.size).toBe(1)

      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'hidden'
      })
      document.dispatchEvent(new Event('visibilitychange'))
      expect(cancelSpy).toHaveBeenCalled()
      expect(rafCallbacks.size).toBe(0)

      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'visible'
      })
      document.dispatchEvent(new Event('visibilitychange'))
      expect(rafCallbacks.size).toBe(1)

      orb.pause()
      expect(rafCallbacks.size).toBe(0)

      orb.play()
      expect(rafCallbacks.size).toBe(1)

      orb.destroy()
      expect(rafCallbacks.size).toBe(0)
      expect(disconnectSpy).toHaveBeenCalledTimes(1)
      expect(svg.childElementCount).toBe(0)
    } finally {
      vi.unstubAllGlobals()
      if (visibility) {
        Object.defineProperty(document, 'visibilityState', visibility)
      } else {
        Reflect.deleteProperty(document, 'visibilityState')
      }
    }
  })
})

describe('full Codex phase + variant mapping', () => {
  it('maps all live activity strings to distinct ThinkingOrbs states and variants', () => {
    expect(
      resolveNativeChatLiveLineLook({ source: 'activity', text: 'Updating the plan' })
    ).toEqual({ phase: 'reasoning', variant: 'twins' })
    expect(
      resolveNativeChatLiveLineLook({ source: 'activity', text: 'Searching the web' })
    ).toEqual({ phase: 'searching', variant: 'lighthouse' })
    expect(
      resolveNativeChatLiveLineLook({ source: 'activity', text: 'Coordinating with another agent' })
    ).toEqual({ phase: 'background', variant: 'spiral' })
    expect(
      resolveNativeChatLiveLineLook({ source: 'activity', text: 'Using an external tool' })
    ).toEqual({ phase: 'working', variant: 'gyro' })
    expect(
      resolveNativeChatLiveLineLook({ source: 'activity', text: 'Compacting the conversation' })
    ).toEqual({ phase: 'compacting', variant: 'default' })
    expect(resolveNativeChatLiveLineLook({ source: 'activity', text: 'Retrying…' })).toEqual({
      phase: 'retrying',
      variant: 'default'
    })
    expect(resolveNativeChatLiveLineLook({ source: 'activity', text: 'Idle' })).toEqual({
      phase: 'idle',
      variant: 'blink'
    })
  })

  it('maps browser tool actions to dedicated using variants', () => {
    expect(
      resolveNativeChatToolRunLook([
        {
          type: 'tool-call',
          callId: 'b1',
          name: 'bash',
          state: 'running',
          input: { command: 'tavro browser screenshot /tmp/out.png' }
        }
      ])
    ).toEqual({ phase: 'using', variant: 'snap' })
    expect(
      resolveNativeChatToolRunLook([
        {
          type: 'tool-call',
          callId: 'b2',
          name: 'bash',
          state: 'running',
          input: { command: 'tavro browser scroll down' }
        }
      ])
    ).toEqual({ phase: 'using', variant: 'scroll' })
    expect(
      resolveNativeChatToolRunLook([
        {
          type: 'tool-call',
          callId: 'b3',
          name: 'bash',
          state: 'running',
          input: { command: 'tavro browser type "hello"' }
        }
      ])
    ).toEqual({ phase: 'using', variant: 'type' })
  })
})

describe('per-agent bespoke compacting animations & Codex retrying orb', () => {
  it.each([
    ['codex', '[data-thinking-orb-phase="compacting"]'],
    ['antigravity', '[data-compact-anim="antigravity"]'],
    ['claude', '[data-claude-circle-loader="aperture"]'],
    ['grok-build', '[data-compact-anim="grok"]'],
    ['dsh', '[data-compact-anim="deepseek"]'],
    ['unknown-agent', '[data-compact-anim="default"]']
  ] as const)('renders dedicated compacting animation for %s', (agent, selector) => {
    const { container } = render(
      <NativeChatAgentContext value={agent}>
        <NativeChatTurnActivityLine
          line={{
            thinking: true,
            stopping: false,
            activityText: 'Compacting the conversation',
            reasoning: null
          }}
        />
      </NativeChatAgentContext>
    )
    expect(container.querySelector(selector)).not.toBeNull()
  })

  it('shows compacting label and animation for Antigravity even when reasoning is present', () => {
    const { container } = render(
      <NativeChatAgentContext value="antigravity">
        <NativeChatTurnActivityLine
          line={{
            thinking: true,
            stopping: false,
            activityText: 'Compacting the conversation',
            reasoning: {
              message: {
                id: 'r1',
                role: 'reasoning',
                source: 'transcript',
                timestamp: 1,
                blocks: []
              },
              markdown: 'Earlier thought'
            }
          }}
        />
      </NativeChatAgentContext>
    )
    expect(container.querySelector('[data-compact-anim="antigravity"]')).not.toBeNull()
    expect(container.textContent).toContain('Compacting context')
  })

  it('renders Codex retrying ThinkingOrb inside NativeChatRetryNoticeRow', () => {
    const { container } = render(
      <NativeChatRetryNoticeRow
        agentName="codex"
        block={{
          type: 'text',
          text: 'Retrying',
          failure: { kind: 'providerRetrying', retry: { attempt: 2, maxRetries: 5 } }
        }}
      />
    )
    expect(container.querySelector('[data-thinking-orb-phase="retrying"]')).not.toBeNull()
  })

  it('pauses gemini compacting glyph when ThinkingVisibleContext or window visibility is hidden', () => {
    const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    try {
      const { container, rerender } = render(
        <ThinkingVisibleContext value={false}>
          <NativeChatThinkingGlyph
            style="gemini"
            live
            phase="compacting"
            sparkleClassName="size-4.5"
          />
        </ThinkingVisibleContext>
      )
      const svg = container.querySelector('[data-compact-anim="antigravity"]')
      expect(svg).not.toBeNull()
      expect(svg?.getAttribute('data-paused')).toBe('true')

      rerender(
        <ThinkingVisibleContext value={true}>
          <NativeChatThinkingGlyph
            style="gemini"
            live
            phase="compacting"
            sparkleClassName="size-4.5"
          />
        </ThinkingVisibleContext>
      )
      expect(svg?.getAttribute('data-paused')).toBeNull()

      act(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          value: 'hidden'
        })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(svg?.getAttribute('data-paused')).toBe('true')

      act(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          value: 'visible'
        })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(svg?.getAttribute('data-paused')).toBeNull()
    } finally {
      if (visibility) {
        Object.defineProperty(document, 'visibilityState', visibility)
      } else {
        Reflect.deleteProperty(document, 'visibilityState')
      }
      document.dispatchEvent(new Event('visibilitychange'))
    }
  })
})
