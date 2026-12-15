// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  evaluateStartupSessionRestored,
  findPrimaryTypingInput,
  isInputElementTypingReady,
  type StartupInputSnapshot
} from './startup-time-to-type-readiness'

const READY_SNAPSHOT: StartupInputSnapshot = {
  workspaceSessionReady: true,
  hydrationSucceeded: true,
  terminalStartupRestorationReady: true,
  activeWorktreeId: 'repo::/workspace',
  activeTabId: 'tab-1',
  activeTabType: 'terminal'
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.closest('[inert], [data-collapsed]')) {
      return [] as unknown as DOMRectList
    }
    return [{ x: 0, y: 0, width: 100, height: 20 }] as unknown as DOMRectList
  })
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function appendTerminalTab(
  tabId: string,
  options: { inert?: boolean; placeholder?: boolean } = {}
) {
  const tab = document.createElement('div')
  tab.setAttribute('data-terminal-tab-id', tabId)
  if (options.inert) {
    tab.setAttribute('inert', '')
  }
  if (options.placeholder) {
    const placeholder = document.createElement('div')
    placeholder.setAttribute('data-terminal-restoring-placeholder', '')
    tab.append(placeholder)
  }
  const xterm = document.createElement('div')
  xterm.className = 'xterm'
  const helper = document.createElement('textarea')
  helper.className = 'xterm-helper-textarea'
  xterm.append(helper)
  tab.append(xterm)
  document.body.append(tab)
  return { tab, xterm, helper }
}

describe('startup time-to-type readiness', () => {
  it('picks the focused visible typing input and ignores inert or disabled candidates', () => {
    const hidden = appendTerminalTab('hidden', { inert: true })
    const active = appendTerminalTab('tab-1')
    const disabled = document.createElement('textarea')
    disabled.disabled = true
    document.body.append(disabled)

    expect(isInputElementTypingReady(disabled)).toBe(false)
    expect(findPrimaryTypingInput(document, 'terminal')?.element).toBe(active.helper)
    expect(findPrimaryTypingInput(document, 'terminal')?.surface).toBe('terminal')

    active.helper.focus()
    const selected = findPrimaryTypingInput(document, 'terminal')
    expect(selected?.element).not.toBe(hidden.helper)
    expect(selected?.surface).toBe('terminal')
    expect(selected?.activeElementMatched).toBe(true)
  })

  it('finds a visible native chat composer field ahead of terminal inputs for chat tabs', () => {
    appendTerminalTab('tab-1')
    const scope = document.createElement('div')
    scope.setAttribute('data-native-chat-composer-scope', '')
    const composer = document.createElement('div')
    composer.setAttribute('data-composer-field', '')
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    composer.append(editable)
    scope.append(composer)
    document.body.append(scope)

    const selected = findPrimaryTypingInput(document, 'agent-session')
    expect(selected?.surface).toBe('native-chat-composer')
    expect(selected?.element).toBe(editable)
  })

  it('reports session restored only after flags settle and the active surface has visible content', () => {
    const { tab } = appendTerminalTab('tab-1')
    expect(evaluateStartupSessionRestored(document, READY_SNAPSHOT)?.surface).toBe('terminal')
    expect(
      evaluateStartupSessionRestored(document, { ...READY_SNAPSHOT, hydrationSucceeded: false })
    ).toBeNull()
    expect(
      evaluateStartupSessionRestored(document, { ...READY_SNAPSHOT, activeTabId: 'tab-2' })
    ).toBeNull()
    expect(
      evaluateStartupSessionRestored(document, { ...READY_SNAPSHOT, activeWorktreeId: null })
    ).toEqual({
      surface: 'none',
      activeTabId: null
    })

    tab.setAttribute('data-collapsed', '')
    expect(evaluateStartupSessionRestored(document, READY_SNAPSHOT)).toBeNull()
  })

  it('waits while the active terminal still shows a restoring placeholder', () => {
    appendTerminalTab('tab-1', { placeholder: true })
    expect(evaluateStartupSessionRestored(document, READY_SNAPSHOT)).toBeNull()
  })
})
