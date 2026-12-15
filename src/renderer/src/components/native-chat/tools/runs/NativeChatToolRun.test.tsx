// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from '../../messages/disclosure/native-chat-disclosure-store'
import { NativeChatToolRun } from './NativeChatToolRun'

afterEach(cleanup)

const blocks: NativeChatBlock[] = [
  {
    type: 'tool-call',
    callId: 'read-1',
    name: 'Read',
    state: 'completed',
    input: { file_path: 'src/main.go', start_line: 10, end_line: 40 },
    durationMs: 20
  },
  { type: 'tool-result', callId: 'read-1', output: 'package main' },
  {
    type: 'tool-call',
    callId: 'edit-1',
    name: 'Edit',
    state: 'completed',
    input: { file_path: 'src/main.go', old_string: 'a', new_string: 'b' },
    durationMs: 80
  },
  { type: 'tool-result', callId: 'edit-1', output: 'updated' },
  {
    type: 'tool-call',
    callId: 'cmd-1',
    name: 'bash',
    state: 'failed',
    input: { command: 'go test ./...' },
    durationMs: 1200
  },
  { type: 'tool-result', callId: 'cmd-1', output: 'FAIL', isError: true }
]

function Store({ children }: { children: React.ReactNode }): React.JSX.Element {
  const store = useNativeChatDisclosures()
  return (
    <NativeChatDisclosureContext.Provider value={store}>
      {children}
    </NativeChatDisclosureContext.Provider>
  )
}

function renderRun(live: boolean): ReturnType<typeof render> {
  return render(
    <Store>
      <NativeChatToolRun
        blocks={blocks}
        expandSignal={false}
        activeTurnIsWorking={live}
        trailing={live}
        disclosureId="run-test"
      />
    </Store>
  )
}

describe('NativeChatToolRun', () => {
  it('shows live summary chips, settles collapsed, and toggles manually', () => {
    const view = renderRun(true)
    const header = (): HTMLButtonElement =>
      view.container.querySelector<HTMLButtonElement>('[data-native-chat-tool-run-header]')!

    expect(header().dataset.nativeChatToolRunState).toBe('live')
    expect(header().getAttribute('aria-expanded')).toBe('true')
    expect(view.container.querySelector('[data-native-chat-tool-run-title]')?.textContent).toBe(
      'Thinking and executing'
    )
    expect(
      view.container.querySelector('[data-native-chat-tool-run-chip="read"]')?.textContent
    ).toBe('1')
    expect(
      view.container.querySelector('[data-native-chat-tool-run-chip="edit"]')?.textContent
    ).toBe('1')
    expect(
      view.container.querySelector('[data-native-chat-tool-run-chip="command"]')?.textContent
    ).toBe('1')
    expect(
      view.container.querySelector('[data-native-chat-tool-run-failures]')?.textContent
    ).toContain('1 failed')
    expect(view.container.querySelector('[data-file-language="go"]')).not.toBeNull()
    expect(view.container.querySelector('[data-native-chat-tool-line]')?.textContent).toContain(
      'src/main.go:10-40'
    )

    view.rerender(
      <Store>
        <NativeChatToolRun
          blocks={blocks}
          expandSignal={false}
          activeTurnIsWorking={false}
          trailing={false}
          disclosureId="run-test"
        />
      </Store>
    )
    expect(header().dataset.nativeChatToolRunState).toBe('settled')
    expect(header().getAttribute('aria-expanded')).toBe('false')
    expect(view.container.querySelector('[data-native-chat-tool-run-title]')?.textContent).toBe(
      'Finished thinking and executing'
    )

    fireEvent.click(header())
    expect(header().getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(header())
    expect(header().getAttribute('aria-expanded')).toBe('false')
  })

  it('binds the active node to the running row when passed rows are collapsed', () => {
    const passed: NativeChatBlock[] = [0, 1, 2, 3].flatMap((index) => [
      {
        type: 'tool-call',
        callId: `passed-${index}`,
        name: 'Read',
        state: 'completed',
        input: { file_path: `src/passed-${index}.ts` }
      },
      { type: 'tool-result', callId: `passed-${index}`, output: 'ok' }
    ])
    const liveBlocks: NativeChatBlock[] = [
      ...passed,
      {
        type: 'tool-call',
        callId: 'failed-1',
        name: 'bash',
        state: 'failed',
        input: { command: 'false' }
      },
      { type: 'tool-result', callId: 'failed-1', output: 'failed', isError: true },
      {
        type: 'tool-call',
        callId: 'running-1',
        name: 'Read',
        state: 'running',
        input: { file_path: 'src/running.ts' }
      }
    ]
    const view = render(
      <Store>
        <NativeChatToolRun
          blocks={liveBlocks}
          expandSignal={false}
          activeTurnIsWorking
          trailing
          disclosureId="run-active"
          asides={{
            before: new Map<NativeChatBlock, readonly React.JSX.Element[]>(),
            after: [<div key="thought-after">after-thought</div>]
          }}
        />
      </Store>
    )
    expect(view.container.querySelector('[data-native-chat-tool-run-expand-passed]')).not.toBeNull()
    const activeRows = view.container.querySelectorAll('[data-native-chat-tool-run-active-row]')
    expect(activeRows).toHaveLength(1)
    expect(activeRows[0]?.textContent).toContain('running.ts')
    expect(activeRows[0]?.textContent).not.toContain('after-thought')
  })
})
