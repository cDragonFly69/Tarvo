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
  expandSignal = false
}: {
  live: boolean
  expandSignal?: boolean
}): React.JSX.Element {
  const store = useNativeChatDisclosures()
  return (
    <NativeChatDisclosureContext.Provider value={store}>
      <RunToggle live={live} expandSignal={expandSignal} />
    </NativeChatDisclosureContext.Provider>
  )
}

function RunToggle({
  live,
  expandSignal
}: {
  live: boolean
  expandSignal: boolean
}): React.JSX.Element {
  const { open, setOpen } = useNativeChatToolRunDisclosure({
    disclosureId: 'run-1',
    live,
    expandSignal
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
})
