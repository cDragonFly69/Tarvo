// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NativeChatToolCallBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatRetryNoticeRow } from '../notices/NativeChatRetryNoticeRow'
import { ClaudeCircleLoader } from './ClaudeCircleLoader'
import {
  CLAUDE_CIRCLE_LOADER_IDS,
  CLAUDE_CIRCLE_LOADER_REGISTRY,
  resolveClaudeCircleLoaderId
} from './claude-circle-loaders'
import { NativeChatThinkingGlyph, ThinkingVisibleContext } from './NativeChatThinkingGlyph'
import { NativeChatTurnActivityLine } from './NativeChatTurnActivityLine'
import {
  resolveNativeChatLiveLineLook,
  resolveNativeChatToolRunLook
} from './native-chat-activity-phase'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function toolCall(
  name: string,
  input: Record<string, unknown> = {},
  extra?: Partial<NativeChatToolCallBlock>
): NativeChatToolCallBlock {
  return {
    type: 'tool-call',
    callId: `call-${name}`,
    name,
    state: 'running',
    input,
    ...extra
  }
}

describe('Claude 24 Circle Loaders mapping', () => {
  it('registers all 24 unique loader IDs and resolves every single one deterministically', () => {
    expect(CLAUDE_CIRCLE_LOADER_IDS).toHaveLength(24)
    expect(new Set(CLAUDE_CIRCLE_LOADER_IDS).size).toBe(24)
    expect(CLAUDE_CIRCLE_LOADER_REGISTRY).toHaveLength(24)

    const resolved = CLAUDE_CIRCLE_LOADER_REGISTRY.map((entry) =>
      resolveClaudeCircleLoaderId(entry.phase, entry.variant, entry.actionHint)
    )
    expect(resolved).toEqual([...CLAUDE_CIRCLE_LOADER_IDS])
    expect(new Set(resolved).size).toBe(24)
  })

  it('maps activity text and tool blocks to exact Circle Loader IDs', () => {
    const editLine = resolveNativeChatLiveLineLook({ source: 'activity', text: 'Editing files' })
    expect(editLine).toEqual({ phase: 'working', variant: 'default', actionHint: 'edit' })
    expect(
      resolveClaudeCircleLoaderId(editLine!.phase, editLine!.variant, editLine!.actionHint)
    ).toBe('venetian')

    const fileChangeLook = resolveNativeChatToolRunLook([
      toolCall('Edit', { file_path: 'src/a.ts' })
    ])
    expect(fileChangeLook).toEqual({ phase: 'working', variant: 'default', actionHint: 'edit' })
    expect(
      resolveClaudeCircleLoaderId(
        fileChangeLook.phase,
        fileChangeLook.variant,
        fileChangeLook.actionHint
      )
    ).toBe('venetian')

    const shellLook = resolveNativeChatToolRunLook([toolCall('bash', { command: 'pnpm test' })])
    expect(shellLook).toEqual({ phase: 'working', variant: 'default' })
    expect(
      resolveClaudeCircleLoaderId(shellLook.phase, shellLook.variant, shellLook.actionHint)
    ).toBe('cascade')

    const webLook = resolveNativeChatToolRunLook([toolCall('WebSearch', { query: 'tavro' })])
    expect(resolveClaudeCircleLoaderId(webLook.phase, webLook.variant, webLook.actionHint)).toBe(
      'radar'
    )

    const readLook = resolveNativeChatToolRunLook([toolCall('Read', { file_path: 'README.md' })])
    expect(resolveClaudeCircleLoaderId(readLook.phase, readLook.variant, readLook.actionHint)).toBe(
      'scanline'
    )

    const subagentLook = resolveNativeChatToolRunLook([toolCall('Task', {})])
    expect(
      resolveClaudeCircleLoaderId(subagentLook.phase, subagentLook.variant, subagentLook.actionHint)
    ).toBe('constellation')

    const mcpLook = resolveNativeChatToolRunLook([
      toolCall(
        'mcp__linear__list_issues',
        {},
        { mcpIdentity: { server: 'linear', tool: 'list_issues' } }
      )
    ])
    expect(resolveClaudeCircleLoaderId(mcpLook.phase, mcpLook.variant, mcpLook.actionHint)).toBe(
      'gyroscope'
    )

    // All 7 browser using:* variants
    expect(resolveClaudeCircleLoaderId('using', 'default')).toBe('lissajous')
    expect(resolveClaudeCircleLoaderId('using', 'tap')).toBe('halftone')
    expect(resolveClaudeCircleLoaderId('using', 'scroll')).toBe('waveform')
    expect(resolveClaudeCircleLoaderId('using', 'type')).toBe('rotor')
    expect(resolveClaudeCircleLoaderId('using', 'zoom')).toBe('moire')
    expect(resolveClaudeCircleLoaderId('using', 'snap')).toBe('cardioid')
    expect(resolveClaudeCircleLoaderId('using', 'record')).toBe('helix')

    // Compacting, retrying, waiting, idle, reasoning
    expect(resolveClaudeCircleLoaderId('compacting', 'default')).toBe('aperture')
    expect(resolveClaudeCircleLoaderId('compacting', 'squeeze')).toBe('iris')
    expect(resolveClaudeCircleLoaderId('compacting', 'fuse')).toBe('gooey')
    expect(resolveClaudeCircleLoaderId('retrying', 'default')).toBe('volute')
    expect(resolveClaudeCircleLoaderId('retrying', 'surge')).toBe('tunnel')
    expect(resolveClaudeCircleLoaderId('waiting', 'default')).toBe('escapement')
    expect(resolveClaudeCircleLoaderId('idle', 'default')).toBe('tide')
    expect(resolveClaudeCircleLoaderId('idle', 'blink')).toBe('corona')
    expect(resolveClaudeCircleLoaderId('reasoning', 'default')).toBe('latitude')
    expect(resolveClaudeCircleLoaderId('reasoning', 'twins')).toBe('meridian')
  })
})

describe('ClaudeCircleLoader DOM & wiring invariants', () => {
  it('assigns globally unique SVG internal IDs when rendering all 24 loaders twice simultaneously', () => {
    const { container } = render(
      <div>
        {CLAUDE_CIRCLE_LOADER_REGISTRY.map((entry) => (
          <div key={`a-${entry.id}`}>
            <ClaudeCircleLoader
              phase={entry.phase}
              variant={entry.variant}
              actionHint={entry.actionHint}
              size={64}
            />
            <ClaudeCircleLoader
              phase={entry.phase}
              variant={entry.variant}
              actionHint={entry.actionHint}
              size={20}
            />
          </div>
        ))}
      </div>
    )

    const svgs = container.querySelectorAll('[data-claude-circle-loader]')
    expect(svgs).toHaveLength(48)

    const idElements = Array.from(container.querySelectorAll('[id]'))
    const ids = idElements.map((el) => el.getAttribute('id'))
    expect(ids.length).toBeGreaterThan(20)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('sets data-paused="true" when ThinkingVisibleContext or window visibility is hidden', () => {
    const visibility = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    try {
      const { container, rerender } = render(
        <ThinkingVisibleContext value={false}>
          <NativeChatThinkingGlyph
            style="claude"
            live
            phase="working"
            actionHint="edit"
            sparkleClassName="size-4.5"
          />
        </ThinkingVisibleContext>
      )
      const svg = container.querySelector('[data-claude-circle-loader="venetian"]')
      expect(svg).not.toBeNull()
      expect(svg?.getAttribute('data-paused')).toBe('true')

      rerender(
        <ThinkingVisibleContext value={true}>
          <NativeChatThinkingGlyph
            style="claude"
            live
            phase="working"
            actionHint="edit"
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

  it('renders StillThinkingIcon with zero circle loader animations when live is false', () => {
    const { container } = render(
      <NativeChatThinkingGlyph
        style="claude"
        live={false}
        phase="working"
        actionHint="edit"
        sparkleClassName="size-4.5"
      />
    )
    expect(container.querySelector('[data-thinking-still="claude"]')).not.toBeNull()
    expect(container.querySelector('[data-claude-circle-loader]')).toBeNull()
  })

  it('resolves live tool looks for Claude inside NativeChatTurnActivityLine', () => {
    const { container, rerender } = render(
      <NativeChatAgentContext value="claude">
        <NativeChatTurnActivityLine
          line={{
            thinking: false,
            stopping: false,
            activityText: null,
            reasoning: null,
            activeTool: {
              block: toolCall('Edit', { file_path: 'src/app.ts' })
            }
          }}
        />
      </NativeChatAgentContext>
    )
    expect(container.querySelector('[data-claude-circle-loader="venetian"]')).not.toBeNull()

    rerender(
      <NativeChatAgentContext value="claude">
        <NativeChatTurnActivityLine
          line={{
            thinking: false,
            stopping: false,
            activityText: null,
            reasoning: null,
            activeTool: {
              block: toolCall('Read', { file_path: 'src/app.ts' })
            }
          }}
        />
      </NativeChatAgentContext>
    )
    expect(container.querySelector('[data-claude-circle-loader="scanline"]')).not.toBeNull()
  })

  it('renders volute for attempt 1 and tunnel for attempt >= 2 in NativeChatRetryNoticeRow for Claude', () => {
    const { container, rerender } = render(
      <NativeChatRetryNoticeRow
        agentName="claude"
        block={{
          type: 'text',
          text: 'Retrying',
          failure: { kind: 'providerRetrying', retry: { attempt: 1, maxRetries: 5 } }
        }}
      />
    )
    expect(container.querySelector('[data-claude-circle-loader="volute"]')).not.toBeNull()

    rerender(
      <NativeChatRetryNoticeRow
        agentName="claude"
        block={{
          type: 'text',
          text: 'Retrying',
          failure: { kind: 'providerRetrying', retry: { attempt: 2, maxRetries: 5 } }
        }}
      />
    )
    expect(container.querySelector('[data-claude-circle-loader="tunnel"]')).not.toBeNull()
  })

  it('registers with IntersectionObserver via observeOffscreenAnimation and toggles data-animation-offscreen', () => {
    type OnIntersection = (entries: { target: Element; isIntersecting: boolean }[]) => void
    let ioCallback!: OnIntersection
    const observed = new Set<Element>()
    const disconnectSpy = vi.fn()
    class MockIO {
      constructor(cb: OnIntersection) {
        ioCallback = cb
      }
      observe(el: Element) {
        observed.add(el)
      }
      unobserve(el: Element) {
        observed.delete(el)
      }
      disconnect() {
        disconnectSpy()
      }
    }
    vi.stubGlobal('IntersectionObserver', MockIO)
    try {
      const { container, unmount } = render(<ClaudeCircleLoader phase="using" variant="zoom" />)
      const svg = container.querySelector('[data-claude-circle-loader="moire"]')
      expect(svg).not.toBeNull()
      expect(observed.has(svg!)).toBe(true)
      expect(svg!.hasAttribute('data-animation-offscreen')).toBe(false)

      ioCallback([{ target: svg!, isIntersecting: false }])
      expect(svg!.hasAttribute('data-animation-offscreen')).toBe(true)

      ioCallback([{ target: svg!, isIntersecting: true }])
      expect(svg!.hasAttribute('data-animation-offscreen')).toBe(false)

      unmount()
      expect(observed.size).toBe(0)
      expect(disconnectSpy).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
