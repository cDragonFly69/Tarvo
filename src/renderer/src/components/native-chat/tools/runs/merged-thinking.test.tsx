// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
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
    'Thinking3 thoughts检查 变更。'
  )
})

it.each([
  ['zh', '思考过程', '6 段'],
  ['en', 'Thinking', '6 thoughts']
] as const)(
  'groups only adjacent history after passed calls collapse (%s)',
  async (language, title, count) => {
    await setRendererUiLanguage(language)
    const members = [
      call('failed', true),
      ...Array.from({ length: 6 }, (_, i) => [thought(String(i + 1)), call(`call-${i}`)]).flat(),
      thought('live')
    ]
    const { container } = render(
      <TooltipProvider>
        <NativeChatAgentContext value="antigravity">
          <WorkRun members={members} />
        </NativeChatAgentContext>
      </TooltipProvider>
    )
    const header = container.querySelector('[data-native-chat-tool-run-header]')!
    fireEvent.click(header)
    expect(header.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(header)
    expect(container.querySelectorAll(settled)).toHaveLength(1)
    const button = container.querySelector(`${settled} button`)!
    expect(button.textContent).toBe(`${title}${count}Step 6.`)
    expect(
      container
        .querySelector('[data-native-chat-reasoning-state="live"]')
        ?.getAttribute('data-native-chat-reasoning-id')
    ).toBe('live')
    fireEvent.click(button)
    expect(
      Array.from(
        container.querySelectorAll(`${settled} li`),
        (li) => li.textContent?.match(/More \d/)?.[0]
      )
    ).toEqual(['More 1', 'More 2', 'More 3', 'More 4', 'More 5', 'More 6'])
    fireEvent.click(container.querySelector('[data-native-chat-tool-run-expand-passed]')!)
    expect(container.querySelectorAll(settled)).toHaveLength(6)
    expect(container.querySelector(`${settled} button`)?.textContent).toBe(`${title}Step 1.`)
  }
)

it.each(['claude-code', 'codex', 'dsh'] as const)(
  'keeps a single settled preview for %s',
  (agent) => {
    const { container } = render(
      <TooltipProvider>
        <NativeChatAgentContext value={agent}>
          <WorkRun members={[call('first'), thought('only')]} />
        </NativeChatAgentContext>
      </TooltipProvider>
    )
    expect(container.querySelector(`${settled} button`)?.textContent).toBe('ThinkingStep only.')
  }
)
