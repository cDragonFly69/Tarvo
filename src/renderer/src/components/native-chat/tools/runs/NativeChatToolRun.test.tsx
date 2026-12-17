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
  it.each([true, false])('keeps tool errors in the details (live=%s)', (live) => {
    const view = renderRun(live)
    const button = view.container.querySelector('button[data-native-chat-tool-run-header]')!
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.querySelector('.text-destructive')).toBeNull()
    expect(Boolean(button.querySelector('.live-activity-focus'))).toBe(live)
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.querySelector('.text-destructive')).not.toBeNull()
    expect(view.container.querySelector('.work-log-scroll-fade')).not.toBeNull()
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })
})
