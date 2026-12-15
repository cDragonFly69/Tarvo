export type StartupInputSnapshot = {
  workspaceSessionReady: boolean
  hydrationSucceeded: boolean
  terminalStartupRestorationReady: boolean
  activeWorktreeId: string | null
  activeTabId: string | null
  activeTabType: string | null
}

export type PrimaryInputSurface = 'terminal' | 'native-chat-composer' | 'generic-input'

export type PrimaryInputReadiness = {
  surface: PrimaryInputSurface
  element: HTMLElement
  tagName: string
  tabIndex: number
  activeElementMatched: boolean
}

export type SessionRestoredReadiness = {
  surface: 'terminal' | 'native-chat' | 'none' | 'other'
  activeTabId: string | null
}

const NATIVE_CHAT_INPUT_SELECTOR =
  '[data-composer-field] textarea, [data-composer-field] [contenteditable="true"], [data-native-chat-composer-scope] textarea, [data-native-chat-composer-scope] [contenteditable="true"]'
const TERMINAL_INPUT_SELECTOR = '.xterm-helper-textarea'
const GENERIC_INPUT_SELECTOR = 'textarea, [contenteditable="true"]'

function isHiddenOrInert(element: Element): boolean {
  return element.closest('[inert], [aria-hidden="true"]') !== null
}

export function isElementVisibleForTyping(element: HTMLElement): boolean {
  if (!element.isConnected || isHiddenOrInert(element) || element.hidden) {
    return false
  }
  if (element.getClientRects().length === 0) {
    return false
  }
  const style = getComputedStyle(element)
  return (
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    style.visibility !== 'collapse' &&
    style.pointerEvents !== 'none'
  )
}

function isEditableElement(element: HTMLElement): boolean {
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
    return !element.disabled && !element.readOnly && !element.matches('[aria-disabled="true"]')
  }
  const contentEditable = element.getAttribute('contenteditable')
  return (
    element.isContentEditable ||
    contentEditable === '' ||
    contentEditable === 'true' ||
    contentEditable === 'plaintext-only'
  )
}

export function isInputElementTypingReady(element: HTMLElement): boolean {
  if (!isEditableElement(element) || !isElementVisibleForTyping(element)) {
    return false
  }
  return element.isContentEditable || element.tabIndex >= 0
}

function collectReadyCandidates(
  root: Document,
  selector: string,
  surface: PrimaryInputSurface
): PrimaryInputReadiness[] {
  const active = root.activeElement
  const ready: PrimaryInputReadiness[] = []
  for (const candidate of root.querySelectorAll(selector)) {
    if (!(candidate instanceof HTMLElement) || !isInputElementTypingReady(candidate)) {
      continue
    }
    ready.push({
      surface,
      element: candidate,
      tagName: candidate.tagName.toLowerCase(),
      tabIndex: candidate.tabIndex,
      activeElementMatched: candidate === active
    })
  }
  return ready
}

/** Prefer the focused ready input, then the active tab's primary composer/terminal input. */
export function findPrimaryTypingInput(
  root: Document = document,
  activeTabType: string | null = null
): PrimaryInputReadiness | null {
  const nativeChat = collectReadyCandidates(
    root,
    NATIVE_CHAT_INPUT_SELECTOR,
    'native-chat-composer'
  )
  const terminal = collectReadyCandidates(root, TERMINAL_INPUT_SELECTOR, 'terminal')
  const generic = collectReadyCandidates(root, GENERIC_INPUT_SELECTOR, 'generic-input')
  const ordered =
    activeTabType === 'agent-session' || activeTabType === 'native-chat'
      ? [...nativeChat, ...terminal, ...generic]
      : [...terminal, ...nativeChat, ...generic]
  return ordered.find((candidate) => candidate.activeElementMatched) ?? ordered[0] ?? null
}

function hasVisibleTerminalContent(root: Document, activeTabId: string | null): boolean {
  const escapedId = activeTabId?.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
  const scopeSelector = escapedId ? `[data-terminal-tab-id="${escapedId}"]` : '.xterm'
  for (const scope of root.querySelectorAll(scopeSelector)) {
    if (!(scope instanceof HTMLElement) || isHiddenOrInert(scope)) {
      continue
    }
    if (scope.getClientRects().length === 0) {
      continue
    }
    if (scope.querySelector('[data-terminal-restoring-placeholder]')) {
      continue
    }
    const xterm = scope.matches('.xterm') ? scope : scope.querySelector('.xterm')
    if (xterm instanceof HTMLElement && xterm.getClientRects().length > 0) {
      return true
    }
  }
  return false
}

function hasVisibleNativeChatContent(root: Document): boolean {
  for (const scope of root.querySelectorAll('[data-native-chat-composer-scope]')) {
    if (scope instanceof HTMLElement && isElementVisibleForTyping(scope)) {
      return true
    }
  }
  return false
}

export function evaluateStartupSessionRestored(
  root: Document,
  snapshot: StartupInputSnapshot
): SessionRestoredReadiness | null {
  if (
    !snapshot.workspaceSessionReady ||
    !snapshot.hydrationSucceeded ||
    !snapshot.terminalStartupRestorationReady
  ) {
    return null
  }
  if (!snapshot.activeWorktreeId) {
    return { surface: 'none', activeTabId: null }
  }
  if (!snapshot.activeTabId) {
    return null
  }
  if (snapshot.activeTabType === 'agent-session' || snapshot.activeTabType === 'native-chat') {
    return hasVisibleNativeChatContent(root)
      ? { surface: 'native-chat', activeTabId: snapshot.activeTabId }
      : null
  }
  if (snapshot.activeTabType === 'terminal' || snapshot.activeTabType === null) {
    return hasVisibleTerminalContent(root, snapshot.activeTabId)
      ? { surface: 'terminal', activeTabId: snapshot.activeTabId }
      : null
  }
  return { surface: 'other', activeTabId: snapshot.activeTabId }
}
