// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { NativeChatToolRun } from './NativeChatToolRun'
import { useNativeChatWorkRun } from './use-native-chat-work-run'

afterEach(async () => {
  cleanup()
  await setRendererUiLanguage('en')
})

function thought(id: string): NativeChatMessage {
  return {
    id,
    role: 'reasoning',
    timestamp: 1000,
    source: 'transcript',
    state: 'running',
    blocks: [{ type: 'text', text: `**Step ${id}**. More ${id}.\nNext line.` }]
  }
}

function call(id: string, isError = false): NativeChatMessage {
  return {
    id,
    role: 'assistant',
    timestamp: 1000,
    source: 'transcript',
    blocks: [
      {
        type: 'tool-call',
        name: 'bash',
        callId: id,
        input: { command: `echo ${id}` },
        state: 'completed'
      },
      { type: 'tool-result', callId: id, output: 'result', isError }
    ]
  }
}

function WorkRun({ members }: { members: NativeChatMessage[] }) {
  const run = useNativeChatWorkRun(members, { revealedDiff: undefined, liveReasoningId: 'live' })!
  return <NativeChatToolRun blocks={run.blocks} asides={run.asides} expandSignal />
}

const settled = '[data-native-chat-reasoning-state="settled"]'

it('skips blank segments and previews the latest prose before fenced code', () => {
  const members: NativeChatMessage[] = [
    call('first'),
    thought('one'),
    { ...thought('two'), blocks: [{ type: 'text', text: '检查 **变更**。下一句。' }] },
    { ...thought('code'), blocks: [{ type: 'text', text: '~~~\nconst n = 1\n~~~' }] },
    { ...thought('empty'), blocks: [] }
  ]
  const { container } = render(
    <TooltipProvider>
      <NativeChatAgentContext value="antigravity">
        <WorkRun members={members} />
      </NativeChatAgentContext>
    </TooltipProvider>
  )
  expect(container.querySelector(`${settled} button`)?.textContent).toBe(
    'Thought3 thoughts检查 变更。'
  )
})
