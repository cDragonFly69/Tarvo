// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../../../../shared/native-chat/native-chat-types'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from '../messages/disclosure/native-chat-disclosure-store'
import { NativeChatAgentContext } from '../native-chat-agent-context'
import { NativeChatApprovalCard } from '../prompts/NativeChatApprovalCard'
import { NativeChatToolRun } from '../tools/runs/NativeChatToolRun'

afterEach(cleanup)

const COMMAND =
  'pnpm exec oxlint src/renderer/src/components/native-chat/tools/lines/NativeChatToolLine.tsx --deny-warnings'

function commandCall(state: NativeChatToolCallBlock['state']): NativeChatToolCallBlock {
  return {
    type: 'tool-call',
    callId: 'cmd-1',
    name: 'run_command',
    input: { CommandLine: COMMAND },
    state,
    ...(state === 'completed' ? { exitCode: 0, durationMs: 1240 } : {}),
    ...(state === 'failed' ? { exitCode: 1, durationMs: 400 } : {})
  }
}

const commandResult = (output: string): NativeChatToolResultBlock => ({
  type: 'tool-result',
  callId: 'cmd-1',
  output
})

function DisclosureProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const store = useNativeChatDisclosures()
  return (
    <NativeChatDisclosureContext.Provider value={store}>
      {children}
    </NativeChatDisclosureContext.Provider>
  )
}

function commandCard(container: HTMLElement): HTMLElement {
  const card = container.querySelector<HTMLElement>('[data-antigravity-command-card="true"]')
  if (!card) {
    throw new Error('missing command card')
  }
  return card
}

function commandLine(container: HTMLElement): HTMLElement {
  const line = commandCard(container).querySelector<HTMLElement>('[data-native-chat-tool-line]')
  if (!line) {
    throw new Error('missing command line')
  }
  return line
}

function outputOpen(container: HTMLElement): boolean {
  const body = commandCard(container).querySelector('[data-slot="collapsible-content"]')
  return body?.getAttribute('data-state') === 'open'
}

function Run({
  state,
  output,
  live
}: {
  state: NativeChatToolCallBlock['state']
  output: string
  live?: boolean
}): React.JSX.Element {
  return (
    <NativeChatAgentContext value="antigravity">
      <DisclosureProvider>
        <NativeChatToolRun
          blocks={[commandCall(state), commandResult(output)]}
          expandSignal={false}
          activeTurnIsWorking={live}
          trailing={live}
          disclosureId="agy-command"
        />
      </DisclosureProvider>
    </NativeChatAgentContext>
  )
}

describe('Antigravity command cards', () => {
  it('starts collapsed for a finished command, opens the command and output, then closes again', () => {
    const output = 'Found 0 warnings and 0 errors.'
    const view = render(<Run state="completed" output={output} />)
    const line = commandLine(view.container)
    expect(line.getAttribute('aria-expanded')).toBe('false')
    expect(line.textContent).toContain('pnpm exec oxlint')
    expect(line.textContent).toContain('exit 0')
    expect(outputOpen(view.container)).toBe(false)
    expect(commandCard(view.container).textContent).not.toContain(output)

    fireEvent.click(line)
    expect(line.getAttribute('aria-expanded')).toBe('true')
    expect(outputOpen(view.container)).toBe(true)
    expect(commandCard(view.container).textContent).toContain(COMMAND)
    expect(commandCard(view.container).textContent).toContain(output)

    fireEvent.click(line)
    expect(line.getAttribute('aria-expanded')).toBe('false')
    expect(outputOpen(view.container)).toBe(false)
    expect(commandCard(view.container).textContent).not.toContain(output)
  })

  it('keeps a reader toggle when later output arrives', () => {
    const view = render(<Run state="running" output="line 1" live />)
    expect(commandLine(view.container).getAttribute('aria-expanded')).toBe('false')
    expect(
      view.container.querySelector('[data-native-chat-tool-run-header] .animate-pulse')
    ).not.toBeNull()

    fireEvent.click(commandLine(view.container))
    expect(commandLine(view.container).getAttribute('aria-expanded')).toBe('true')

    view.rerender(<Run state="running" output={'line 1\nline 2'} live />)
    expect(commandLine(view.container).getAttribute('aria-expanded')).toBe('true')
    expect(commandCard(view.container).textContent).toContain('line 2')

    fireEvent.click(commandLine(view.container))
    view.rerender(<Run state="completed" output={'line 1\nline 2\nline 3'} />)
    expect(commandLine(view.container).getAttribute('aria-expanded')).toBe('false')
    expect(commandCard(view.container).textContent).not.toContain('line 3')
  })

  it('starts a failed command collapsed and keeps approval actions clickable', () => {
    const onChoose = vi.fn()
    const view = render(
      <NativeChatAgentContext value="antigravity">
        <DisclosureProvider>
          <NativeChatToolRun
            blocks={[commandCall('failed'), { ...commandResult('FAIL'), isError: true }]}
            expandSignal={false}
            activeTurnIsWorking={false}
            trailing={false}
            disclosureId="agy-failed"
          />
          <NativeChatApprovalCard
            approval={{
              title: 'Run this command?',
              toolName: 'run_command',
              description: 'Check the chat tools',
              detail: JSON.stringify({ command: COMMAND }),
              options: [
                { label: 'Allow', send: 'accept' },
                { label: 'Deny', send: 'decline' }
              ]
            }}
            onChoose={onChoose}
          />
        </DisclosureProvider>
      </NativeChatAgentContext>
    )
    expect(commandLine(view.container).getAttribute('aria-expanded')).toBe('false')
    expect(commandCard(view.container).textContent).not.toContain('FAIL')
    const actions = view.container.querySelector('[data-native-chat-approval-actions]')
    expect(actions).not.toBeNull()
    expect(commandCard(view.container).contains(actions)).toBe(false)
    const allow = [...(actions?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === 'Allow'
    )
    expect(allow).toBeTruthy()
    fireEvent.click(allow!)
    expect(onChoose).toHaveBeenCalledWith('accept')
  })
})
