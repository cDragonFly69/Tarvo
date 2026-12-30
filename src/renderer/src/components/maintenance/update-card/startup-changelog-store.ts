import { useSyncExternalStore } from 'react'

type ChangelogPresentationState = {
  dialogOpen: boolean
  noticeOpen: boolean
}

let state: ChangelogPresentationState = { dialogOpen: false, noticeOpen: false }
let autoPresentedThisSession = false
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): ChangelogPresentationState {
  return state
}

export function useStartupChangelogCardOpen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot).dialogOpen
}

export function useStartupChangelogNoticeOpen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot).noticeOpen
}

export function openStartupChangelogNotice(): void {
  if (!state.noticeOpen && !state.dialogOpen) {
    state = { dialogOpen: false, noticeOpen: true }
    emit()
  }
}

export function closeStartupChangelogNotice(): void {
  if (state.noticeOpen) {
    state = { ...state, noticeOpen: false }
    emit()
  }
}

export function openStartupChangelogCard(): void {
  if (!state.dialogOpen || state.noticeOpen) {
    state = { dialogOpen: true, noticeOpen: false }
    emit()
  }
}

export function closeStartupChangelogCard(): void {
  if (state.dialogOpen || state.noticeOpen) {
    state = { dialogOpen: false, noticeOpen: false }
    emit()
  }
}

export function hasAutoPresentedStartupChangelogThisSession(): boolean {
  return autoPresentedThisSession
}

export function markAutoPresentedStartupChangelogThisSession(): void {
  autoPresentedThisSession = true
}

export function resetStartupChangelogSessionForTests(): void {
  state = { dialogOpen: false, noticeOpen: false }
  autoPresentedThisSession = false
  emit()
}
