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
    input: { file_path: 'src/main.go' },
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
})
