// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatReasoningRow, liveReasoningPreview } from './NativeChatReasoningRow'

afterEach(() => {
  cleanup()
})

describe('liveReasoningPreview', () => {
  it('extracts the latest non-empty markdown-stripped line', () => {
    expect(
      liveReasoningPreview('# Plan\n\n- Inspect **network-forwarding.ts**\n- Check `keepAlive`\n')
    ).toBe('Check keepAlive')
    expect(liveReasoningPreview('   \n\n  ')).toBe('')
  })
})

describe('NativeChatReasoningRow live preview', () => {
  it('shows immediate live thought preview while streaming and hides it once completed', () => {
    const liveView = render(
      <NativeChatAgentContext value="antigravity">
        <NativeChatReasoningRow
          turnIsWorking
          message={{
            id: 'r-live-1',
            role: 'reasoning',
            state: 'running',
            timestamp: 1000
          }}
          markdown={'Step 1\nChecking proxy latency right now.'}
        />
      </NativeChatAgentContext>
    )
    const preview = liveView.container.querySelector('[data-native-chat-reasoning-preview="live"]')
    expect(preview?.textContent).toBe('Checking proxy latency right now.')
    liveView.unmount()

    const settledView = render(
      <NativeChatAgentContext value="antigravity">
        <NativeChatReasoningRow
          turnIsWorking={false}
          message={{
            id: 'r-live-2',
            role: 'reasoning',
            state: 'completed',
            timestamp: 1000,
            completedAt: 4000
          }}
          markdown={'Step 1\nChecking proxy latency right now.'}
        />
      </NativeChatAgentContext>
    )
    expect(
      settledView.container.querySelector('[data-native-chat-reasoning-preview="live"]')
    ).toBeNull()
  })
})
