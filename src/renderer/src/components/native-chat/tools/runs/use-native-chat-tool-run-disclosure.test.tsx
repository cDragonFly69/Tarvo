// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from '../../messages/disclosure/native-chat-disclosure-store'
import { useNativeChatToolRunDisclosure } from './use-native-chat-tool-run-disclosure'

afterEach(cleanup)

function Harness({
  live,
  expandSignal = false,
  revealedDiff
}: {
  live: boolean
  expandSignal?: boolean
  revealedDiff?: { messageId: string; editKey: string; fileIndex: number; requestId: number }
}): React.JSX.Element {
  const store = useNativeChatDisclosures()
  return (
    <NativeChatDisclosureContext.Provider value={store}>
      <RunToggle live={live} expandSignal={expandSignal} revealedDiff={revealedDiff} />
    </NativeChatDisclosureContext.Provider>
  )
}

function RunToggle({
  live,
  expandSignal,
  revealedDiff
}: {
  live: boolean
  expandSignal: boolean
  revealedDiff?: { messageId: string; editKey: string; fileIndex: number; requestId: number }
}): React.JSX.Element {
  const { open, setOpen } = useNativeChatToolRunDisclosure({
    disclosureId: 'run-1',
    live,
    expandSignal,
    revealedDiff
  })
  return (
    <button type="button" data-open={open ? 'true' : 'false'} onClick={() => setOpen(!open)}>
      toggle
    </button>
  )
}

describe('useNativeChatToolRunDisclosure', () => {
  it('opens while live, auto-collapses on completion, and keeps manual toggles afterwards', () => {
    const view = render(<Harness live />)
    const button = (): HTMLButtonElement => view.container.querySelector('button')!
    expect(button().dataset.open).toBe('true')

    view.rerender(<Harness live={false} />)
    expect(button().dataset.open).toBe('false')

    fireEvent.click(button())
    expect(button().dataset.open).toBe('true')

    view.rerender(<Harness live={false} />)
    expect(button().dataset.open).toBe('true')

    fireEvent.click(button())
    expect(button().dataset.open).toBe('false')

    view.rerender(<Harness live />)
    expect(button().dataset.open).toBe('true')

    view.rerender(<Harness live={false} />)
    expect(button().dataset.open).toBe('false')
  })

  it('opens a settled run when it is revealed', () => {
    const view = render(<Harness live={false} expandSignal />)
    const button = (): HTMLButtonElement => view.container.querySelector('button')!
    expect(button().dataset.open).toBe('true')
    fireEvent.click(button())
    expect(button().dataset.open).toBe('false')
  })

  it('keeps the run open when a settle arrives with an explicit expand signal or diff reveal', () => {
    const expanded = render(<Harness live expandSignal />)
    expanded.rerender(<Harness live={false} expandSignal />)
    expect(expanded.container.querySelector('button')!.dataset.open).toBe('true')
    expanded.unmount()

    const revealedDiff = {
      messageId: 'msg-1',
      editKey: 'Edit:0',
      fileIndex: 0,
      requestId: 7
    }
    const revealed = render(<Harness live revealedDiff={revealedDiff} />)
    revealed.rerender(<Harness live={false} revealedDiff={revealedDiff} />)
    expect(revealed.container.querySelector('button')!.dataset.open).toBe('true')
  })
})
