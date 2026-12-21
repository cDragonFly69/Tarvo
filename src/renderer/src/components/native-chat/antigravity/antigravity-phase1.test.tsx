// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { agentRuntimeId } from '../../../../../shared/native-chat/agent-runtime'
import type {
  NativeChatBlock,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../../../../shared/native-chat/native-chat-types'
import { NativeChatMarkdown } from '../markdown/NativeChatMarkdown'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from '../messages/disclosure/native-chat-disclosure-store'
import { NativeChatReasoningRow } from '../messages/reasoning/NativeChatReasoningRow'
import { NativeChatTurnActivityLine } from '../messages/reasoning/NativeChatTurnActivityLine'
import { NativeChatUserBubble } from '../messages/rows/NativeChatUserBubble'
import { NativeChatAgentContext } from '../native-chat-agent-context'
import { NativeChatToolRun } from '../tools/runs/NativeChatToolRun'
import { NativeChatSurface } from '../NativeChatSurface'
import type { NativeChatSurfaceState } from '../use-native-chat-surface'

afterEach(cleanup)

const ANTIGRAVITY_AGENTS = ['antigravity', 'antigravity-cli', 'agy'] as const

const readCall: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'read-1',
  name: 'read_file',
  input: {
    Path: 'src/renderer/src/components/native-chat/NativeChatSurface.tsx',
    StartLine: 1,
    EndLine: 67
  },
  state: 'completed',
  durationMs: 120
}

const readResult: NativeChatToolResultBlock = {
  type: 'tool-result',
  callId: 'read-1',
  output: 'export function NativeChatSurface() {}'
}

const commandCall: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'cmd-1',
  name: 'run_command',
  input: { CommandLine: 'pnpm exec oxlint src/renderer/src/components/native-chat/' },
  state: 'completed',
  exitCode: 0,
  durationMs: 1240
}

const commandResult: NativeChatToolResultBlock = {
  type: 'tool-result',
  callId: 'cmd-1',
  output: 'Found 0 warnings and 0 errors.'
}

const blocks: NativeChatBlock[] = [readCall, readResult, commandCall, commandResult]

function DisclosureProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const store = useNativeChatDisclosures()
  return (
    <TooltipProvider>
      <NativeChatDisclosureContext.Provider value={store}>
        {children}
      </NativeChatDisclosureContext.Provider>
    </TooltipProvider>
  )
}

describe('Antigravity phase-1 UI and antigravity-cli mapping', () => {
  it.each(ANTIGRAVITY_AGENTS)('maps %s to the antigravity runtime', (agent) => {
    expect(agentRuntimeId(agent)).toBe('antigravity')
  })

  it.each(ANTIGRAVITY_AGENTS)('normalizes the surface agent attribute for %s', (agent) => {
    const surface = {
      rootRef: { current: null },
      rootProps: {},
      appearance: { colorScheme: 'light' },
      find: { isOpen: false, query: '' },
      sessionHistory: 'conversation',
      menu: null,
      linkActionRequest: null,
      closeLinkActions: () => {},
      onLinkClick: () => {}
    } as unknown as NativeChatSurfaceState
    const view = render(
      <NativeChatSurface surface={surface} working={false} agent={agent}>
        <span>chat</span>
      </NativeChatSurface>
    )
    expect(
      view.container
        .querySelector('[data-native-chat-agent]')
        ?.getAttribute('data-native-chat-agent')
    ).toBe('antigravity')
  })

  it.each(ANTIGRAVITY_AGENTS)('renders the ice-blue bubble and classic tools for %s', (agent) => {
    const bubble = render(
      <NativeChatAgentContext value={agent}>
        <NativeChatUserBubble>hello</NativeChatUserBubble>
      </NativeChatAgentContext>
    )
    const card = bubble.container.querySelector('[data-antigravity-user-card="true"]')
    expect(card).not.toBeNull()
    expect(card?.className).toContain('max-w-[78%]')
    expect(card?.className).toContain('rounded-2xl')
    expect(card?.className).toContain('border-[var(--ag-user-border)]')
    expect(card?.className).toContain('bg-[var(--ag-user-surface)]')
    bubble.unmount()

    const run = render(
      <NativeChatAgentContext value={agent}>
        <DisclosureProvider>
          <NativeChatToolRun
            blocks={blocks}
            expandSignal={false}
            activeTurnIsWorking={false}
            trailing
            disclosureId={`classic:${agent}`}
          />
        </DisclosureProvider>
      </NativeChatAgentContext>
    )
    expect(run.container.querySelector('[data-work-log]')).toBeNull()
    expect(run.container.querySelector('[data-antigravity-tool-run="true"]')).not.toBeNull()
    expect(
      run.container
        .querySelector('[data-native-chat-tool-run-header]')
        ?.getAttribute('aria-expanded')
    ).toBe('true')
    expect(run.container.querySelector('[data-antigravity-file-pill="true"]')).not.toBeNull()
    const commandCard = run.container.querySelector('[data-antigravity-command-card="true"]')
    expect(commandCard).not.toBeNull()
    expect(
      commandCard?.querySelector('[data-native-chat-tool-line]')?.getAttribute('aria-expanded')
    ).toBe('true')
    expect(commandCard?.textContent).toContain('exit 0')
    run.unmount()
  })

  it.each(ANTIGRAVITY_AGENTS)('renders verb-first markdown file pills for %s', (agent) => {
    const view = render(
      <NativeChatAgentContext value={agent}>
        <NativeChatMarkdown
          variant="document"
          content="Edited [NativeChatSurface.tsx](/repo/NativeChatSurface.tsx)."
        />
      </NativeChatAgentContext>
    )
    expect(view.container.querySelectorAll('[data-antigravity-file-pill="true"]')).toHaveLength(1)
    expect(view.container.querySelector('[data-native-chat-file-chip]')).toBeNull()
    const anchor = view.container.querySelector('a[data-native-chat-file-link]')
    expect(anchor).not.toBeNull()
    expect(anchor?.textContent).toContain('NativeChatSurface.tsx')
  })

  it.each(ANTIGRAVITY_AGENTS)(
    'renders the four-point thought block with duration and starry live line for %s',
    (agent) => {
      const thought = render(
        <NativeChatAgentContext value={agent}>
          <NativeChatReasoningRow
            message={{
              id: 'ag-thought',
              role: 'reasoning',
              state: 'completed',
              timestamp: 1000,
              completedAt: 5000
            }}
            markdown="Checked the workspace before editing."
          />
        </NativeChatAgentContext>
      )
      expect(thought.container.querySelector('[data-native-chat-thinking="gemini"]')).not.toBeNull()
      expect(thought.container.textContent).toMatch(/4s/)
      expect(thought.container.textContent).not.toContain('Checked the workspace')
      thought.unmount()

      const activity = render(
        <NativeChatAgentContext value={agent}>
          <NativeChatTurnActivityLine
            line={{ thinking: true, stopping: false, activityText: null, reasoning: null }}
          />
        </NativeChatAgentContext>
      )
      expect(activity.container.querySelector('.lucide-sparkles')).not.toBeNull()
      expect(activity.container.querySelector('[data-task-working-shimmer]')).not.toBeNull()
      expect(activity.container.querySelector('[data-native-chat-activity-preview]')).toBeNull()
    }
  )
})
