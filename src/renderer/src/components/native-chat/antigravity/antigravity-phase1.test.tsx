// @vitest-environment happy-dom

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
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
import { NativeChatUserBubble } from '../messages/rows/NativeChatUserBubble'
import { NativeChatAgentContext } from '../native-chat-agent-context'
import { NativeChatToolRun } from '../tools/runs/NativeChatToolRun'
import { NativeChatDiffCard } from '../tools/diffs/NativeChatDiffCard'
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

  it.each(ANTIGRAVITY_AGENTS)('keeps the ice-blue bubble and file labels for %s', (agent) => {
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
          <NativeChatToolRun blocks={blocks} expandSignal activeTurnIsWorking={false} trailing />
        </DisclosureProvider>
      </NativeChatAgentContext>
    )
    expect(run.container.querySelector('[data-antigravity-file-pill="true"]')).not.toBeNull()
    // Commands are plain rows like every other step, not cards.
    const rows = [...run.container.querySelectorAll('[data-native-chat-tool-line]')]
    expect(rows).toHaveLength(2)
    expect(rows.every((line) => line.parentElement?.className === '')).toBe(true)
    run.unmount()
  })

  it.each(ANTIGRAVITY_AGENTS)('renders shared markdown file links for %s', (agent) => {
    const view = render(
      <NativeChatAgentContext value={agent}>
        <NativeChatMarkdown
          variant="document"
          content="Edited [NativeChatSurface.tsx](/repo/NativeChatSurface.tsx)."
        />
      </NativeChatAgentContext>
    )
    expect(view.container.querySelector('[data-antigravity-file-pill]')).toBeNull()
    expect(view.container.querySelector('[data-native-chat-file-chip]')).not.toBeNull()
    const anchor = view.container.querySelector('a[data-native-chat-file-link]')
    expect(anchor).not.toBeNull()
    expect(anchor?.textContent).toContain('NativeChatSurface.tsx')
  })

  it.each(ANTIGRAVITY_AGENTS)(
    'uses the transparent hover-lit file pill in diff cards for %s',
    (agent) => {
      const view = render(
        <NativeChatAgentContext value={agent}>
          <NativeChatDiffCard
            file={{
              path: 'src/renderer/src/tmp-dev-spec.md',
              oldPath: null,
              changeKind: 'edited',
              added: 34,
              removed: 0,
              lineNumbersKnown: true,
              truncated: false,
              lines: []
            }}
          />
        </NativeChatAgentContext>
      )
      const pill = view.container.querySelector('[data-antigravity-file-pill="true"]')
      expect(pill).not.toBeNull()
      expect(pill?.className).toContain('bg-transparent')
      expect(pill?.className).toContain('border-0')
      expect(pill?.className).toContain('font-mono')
      expect(pill?.className).toContain('hover:bg-[var(--ag-pill-hover-surface)]')
      expect(pill?.className).not.toContain('bg-chat-inline-code-surface')
      expect(pill?.className).not.toContain('border-chat-code-border')
      expect(pill?.textContent).toContain('tmp-dev-spec.md')
    }
  )

  it('keeps the Antigravity tool file pill transparent until hover', () => {
    const css = readFileSync(join(import.meta.dirname, 'antigravity-chat-tokens.css'), 'utf8')
    expect(css).toContain('--ag-pill-foreground: #475569;')
    expect(css).toContain('--ag-pill-hover-foreground: #1e293b;')
    expect(css).toContain('--ag-pill-hover-surface: rgba(15, 23, 42, 0.05);')
    expect(css).toContain('--ag-pill-foreground: #cbd5e1;')
    expect(css).toContain('--ag-pill-hover-foreground: #f1f5f9;')
    expect(css).toContain('--ag-pill-hover-surface: rgba(255, 255, 255, 0.07);')
    expect(css).not.toContain('--ag-pill-surface')
    expect(css).not.toContain('--ag-pill-border')
  })
})
