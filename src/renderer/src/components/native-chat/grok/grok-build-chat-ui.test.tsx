// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../../shared/native-chat/native-chat-types'
import { NativeChatAgentContext } from '../native-chat-agent-context'
import { NativeChatUserBubble } from '../messages/rows/NativeChatUserBubble'
import { NativeChatReasoningRow } from '../messages/reasoning/NativeChatReasoningRow'
import { NativeChatTurnActivityLine } from '../messages/reasoning/NativeChatTurnActivityLine'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from '../messages/disclosure/native-chat-disclosure-store'
import { NativeChatToolLine } from '../tools/lines/NativeChatToolLine'
import { NativeChatToolRun } from '../tools/runs/NativeChatToolRun'
import { formatGrokBuildDuration } from './grok-build-duration'

afterEach(cleanup)

function Store({ children }: { children: React.ReactNode }): React.JSX.Element {
  const store = useNativeChatDisclosures()
  return (
    <NativeChatDisclosureContext.Provider value={store}>
      {children}
    </NativeChatDisclosureContext.Provider>
  )
}

const readBlock: NativeChatBlock = {
  type: 'tool-call',
  callId: 'read-1',
  name: 'Read',
  state: 'completed',
  input: { file_path: '/workspace/.grok/skills/og/SKILL.md' }
}

const searchBlock: NativeChatBlock = {
  type: 'tool-call',
  callId: 'search-1',
  name: 'Grep',
  state: 'completed',
  input: { pattern: 'shimmer' }
}

const commandBlock: NativeChatBlock = {
  type: 'tool-call',
  callId: 'cmd-1',
  name: 'bash',
  state: 'completed',
  exitCode: 0,
  input: { command: 'pnpm tc:web' }
}

const editBlock: NativeChatBlock = {
  type: 'tool-call',
  callId: 'edit-1',
  name: 'Edit',
  state: 'completed',
  input: {
    file_path: 'src/app.tsx',
    old_string: 'a\nb',
    new_string: 'a\nb\nc'
  }
}

const thought: NativeChatMessage = {
  id: 'thought-1',
  role: 'reasoning',
  source: 'transcript',
  state: 'completed',
  timestamp: 1_000,
  completedAt: 12_000,
  journalRevision: 1,
  blocks: [{ type: 'text', text: 'Look at the layout before changing it.' }]
}

describe('formatGrokBuildDuration', () => {
  it('uses Chinese and English clocks', () => {
    expect(formatGrokBuildDuration(33, 'zh-CN')).toBe('33秒')
    expect(formatGrokBuildDuration(63, 'zh-CN')).toBe('1分钟3秒')
    expect(formatGrokBuildDuration(33, 'en')).toBe('33s')
    expect(formatGrokBuildDuration(63, 'en')).toBe('1m 3s')
  })
})

describe('Grok Build chat UI', () => {
  it('keeps the user bubble on Grok and leaves other agents alone', () => {
    const grok = render(
      <NativeChatAgentContext value="grok">
        <NativeChatUserBubble>你好</NativeChatUserBubble>
      </NativeChatAgentContext>
    )
    const bubble = grok.container.querySelector('[data-grok-user-bubble="true"]')
    expect(bubble).not.toBeNull()
    expect(bubble?.className).toContain('rounded-[17px]')
    expect(bubble?.className).toContain('bg-white')
    grok.unmount()

    const claude = render(
      <NativeChatAgentContext value="claude">
        <NativeChatUserBubble>hello</NativeChatUserBubble>
      </NativeChatAgentContext>
    )
    expect(claude.container.querySelector('[data-grok-user-bubble]')).toBeNull()
    expect(claude.container.querySelector('[data-grok-user-bubble="true"]')).toBeNull()
  })

  it('shows a 3×3 grid, shimmer, and a live clock only for Grok', () => {
    const view = render(
      <NativeChatAgentContext value="grok">
        <NativeChatTurnActivityLine
          startedAt={Date.now() - 11_000}
          line={{
            thinking: true,
            stopping: false,
            activityText: 'Refining dashboard layout and styling',
            reasoning: null
          }}
        />
      </NativeChatAgentContext>
    )
    expect(view.container.querySelectorAll('[data-grok-build-dot-grid] > span')).toHaveLength(9)
    expect(view.container.querySelector('[data-task-working-shimmer]')).not.toBeNull()
    expect(view.container.querySelector('[data-grok-build-elapsed]')?.textContent).toMatch(/· \d+s/)
    view.unmount()

    const claude = render(
      <NativeChatAgentContext value="claude">
        <NativeChatTurnActivityLine
          line={{ thinking: true, stopping: false, activityText: null, reasoning: null }}
        />
      </NativeChatAgentContext>
    )
    expect(claude.container.querySelector('[data-grok-build-dot-grid]')).toBeNull()
    expect(claude.container.querySelector('[data-grok-build-progress]')).toBeNull()
  })

  it('folds the thinking result without a card and opens the body', () => {
    const view = render(
      <NativeChatAgentContext value="grok">
        <Store>
          <NativeChatReasoningRow
            message={thought}
            markdown="Look at the layout before changing it."
          />
        </Store>
      </NativeChatAgentContext>
    )
    const fold = view.getByRole('button', { name: 'Thought for 11s' })
    const thoughtRow = fold.closest('[data-grok-build-thought]')
    expect(thoughtRow).not.toBeNull()
    expect(
      thoughtRow?.querySelector('[data-slot="collapsible-content"]')?.getAttribute('data-state')
    ).toBe('closed')
    fireEvent.click(fold)
    expect(
      thoughtRow?.querySelector('[data-slot="collapsible-content"]')?.getAttribute('data-state')
    ).toBe('open')
    expect(view.container.textContent).toContain('Look at the layout before changing it.')
    fireEvent.click(fold)
    expect(
      thoughtRow?.querySelector('[data-slot="collapsible-content"]')?.getAttribute('data-state')
    ).toBe('closed')
  })

  it('draws borderless read, search, command, and edit rows and opens detail', () => {
    const view = render(
      <NativeChatAgentContext value="grok">
        <Store>
          <NativeChatToolLine block={readBlock} disclosureKey="read" />
          <NativeChatToolLine block={searchBlock} disclosureKey="search" />
          <NativeChatToolLine
            block={commandBlock}
            disclosureKey="command"
            result={{ type: 'tool-result', callId: 'cmd-1', output: 'web ok' }}
          />
          <NativeChatToolLine block={editBlock} disclosureKey="edit" />
        </Store>
      </NativeChatAgentContext>
    )
    expect(view.container.textContent).toContain('Read')
    expect(view.container.textContent).toContain('/workspace/.grok/skills/og/SKILL.md')
    expect(view.container.textContent).toContain('Searched files for “shimmer”')
    expect(view.container.textContent).toContain('Run')
    expect(view.container.textContent).toContain('pnpm tc:web')
    expect(view.container.textContent).toContain('Done')
    expect(view.container.textContent).toContain('+3')
    expect(view.container.textContent).toContain('-2')
    expect(view.container.querySelector('[data-grok-build-tool-line] .border')).toBeNull()

    const command = view.container.querySelectorAll(
      '[data-native-chat-tool-line]'
    )[2] as HTMLElement
    expect(command.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(command)
    expect(command.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.textContent).toContain('web ok')

    view.unmount()
    const claude = render(
      <NativeChatAgentContext value="claude">
        <Store>
          <NativeChatToolLine block={readBlock} disclosureKey="claude-read" />
        </Store>
      </NativeChatAgentContext>
    )
    expect(claude.container.querySelector('[data-grok-build-tool-line]')).toBeNull()
    expect(claude.container.textContent).not.toContain('Searched files for')
  })

  it('truncates a long search query and a long command without dropping the status', () => {
    const longQuery = `shimmer-${'layout-token-'.repeat(12)}overflow`
    const longCommand = `pnpm tc:web --filter ${'native-chat-package-'.repeat(8)}`
    const view = render(
      <NativeChatAgentContext value="grok">
        <Store>
          <NativeChatToolLine
            block={{
              type: 'tool-call',
              callId: 'search-long',
              name: 'Grep',
              state: 'completed',
              input: { pattern: longQuery }
            }}
            disclosureKey="search-long"
          />
          <NativeChatToolLine
            block={{
              type: 'tool-call',
              callId: 'cmd-long',
              name: 'bash',
              state: 'completed',
              exitCode: 0,
              input: { command: longCommand }
            }}
            disclosureKey="command-long"
          />
        </Store>
      </NativeChatAgentContext>
    )

    const searchLine = view.container.querySelectorAll('[data-native-chat-tool-line]')[0]
    expect(searchLine?.className).toContain('min-w-0')
    expect(searchLine?.className).toContain('overflow-hidden')
    const searchSentence = searchLine?.querySelector('span')
    expect(searchSentence?.textContent).toContain('Searched files for')
    expect(searchSentence?.textContent).toContain('shimmer-layout-token')
    expect(searchSentence?.textContent).toContain('…')
    expect(searchSentence?.textContent).not.toContain(longQuery)
    expect(searchSentence?.className).toContain('min-w-0')
    expect(searchSentence?.className).toContain('truncate')
    expect(searchSentence?.className.split(/\s+/)).not.toContain('shrink-0')

    const commandLine = view.container.querySelectorAll('[data-native-chat-tool-line]')[1]
    const commandCapsule = commandLine?.querySelector('span[title]')
    const commandTitle = commandCapsule?.getAttribute('title') ?? ''
    expect(commandTitle.startsWith('pnpm tc:web --filter')).toBe(true)
    expect(commandTitle).toContain('…')
    expect(commandTitle).not.toBe(longCommand)
    expect(commandCapsule?.className).toContain('min-w-0')
    expect(commandCapsule?.className).toContain('max-w-full')
    expect(commandCapsule?.className).toContain('overflow-hidden')
    expect(commandCapsule?.className.split(/\s+/)).not.toContain('truncate')
    const commandText = commandCapsule?.querySelector('span')
    expect(commandText?.textContent).toBe(commandTitle)
    expect(commandText?.className).toContain('truncate')
    expect(commandText?.className).toContain('max-w-full')
    const status = commandLine?.querySelector('[data-grok-build-tool-status]')
    expect(status?.className).toContain('shrink-0')
    expect(status?.textContent).toBe('Done')
  })

  it('keeps the live tool stream open and settles it without the shimmer', () => {
    const blocks = [readBlock, searchBlock]
    const live = render(
      <NativeChatAgentContext value="grok">
        <Store>
          <NativeChatToolRun
            blocks={blocks}
            expandSignal={false}
            activeTurnIsWorking
            trailing
            disclosureId="grok-live"
            turnStartedAt={Date.now() - 4_000}
          />
        </Store>
      </NativeChatAgentContext>
    )
    const header = live.container.querySelector('[data-native-chat-tool-run-header]')
    expect(header?.getAttribute('data-native-chat-tool-run-state')).toBe('live')
    expect(header?.getAttribute('aria-expanded')).toBe('true')
    expect(live.container.querySelectorAll('[data-grok-build-dot-grid] > span')).toHaveLength(9)
    expect(live.container.querySelector('[data-task-working-shimmer]')).not.toBeNull()
    expect(live.container.querySelector('[data-grok-build-tool-line]')).not.toBeNull()
    live.unmount()

    const settled = render(
      <NativeChatAgentContext value="grok">
        <Store>
          <NativeChatToolRun
            blocks={blocks}
            expandSignal={false}
            activeTurnIsWorking={false}
            trailing={false}
            disclosureId="grok-settled"
            turnStartedAt={1_000}
            turnEndedAt={12_000}
            turnWorkedSeconds={11}
          />
        </Store>
      </NativeChatAgentContext>
    )
    const settledHeader = settled.container.querySelector('[data-native-chat-tool-run-header]')
    expect(settledHeader?.getAttribute('data-native-chat-tool-run-state')).toBe('settled')
    expect(settledHeader?.getAttribute('aria-expanded')).toBe('false')
    expect(settled.container.querySelector('[data-grok-build-dot-grid]')).toBeNull()
    expect(settled.container.querySelector('[data-task-working-shimmer]')).toBeNull()
    expect(settled.container.textContent).toContain('Finished in 11s')
    fireEvent.click(settledHeader as Element)
    expect(settled.container.querySelector('[data-grok-build-tool-line]')).not.toBeNull()
  })
})
