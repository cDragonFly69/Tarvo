import { useCallback, useEffect, useRef } from 'react'
import type { LucideIcon } from 'lucide-react'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'

/** One row a pane adds to its group's More menu. */
export type WorkspaceBarAction = {
  id: string
  label: string
  Icon: LucideIcon
  disabled?: boolean
  run: () => void
}

type SlotName = 'crumb' | 'status'
type PaneContent = {
  slots: Readonly<Record<string, HTMLElement | undefined>>
  actions: Readonly<Record<string, readonly WorkspaceBarAction[] | undefined>>
}

const NO_ACTIONS: readonly WorkspaceBarAction[] = []
const slotKey = (groupId: string, slot: SlotName): string => `${groupId}:${slot}`

// A pane sits outside its group's strip in the tree, so the two meet here instead of through props.
const useWorkspaceBarPaneContent = create<PaneContent>(() => ({ slots: {}, actions: {} }))

/** Attach to the strip element that pane content is portaled into. */
export function useWorkspaceBarSlotRef(
  groupId: string,
  slot: SlotName
): (node: HTMLElement | null) => (() => void) | undefined {
  return useCallback(
    (node) => {
      if (!node) {
        return undefined
      }
      const key = slotKey(groupId, slot)
      useWorkspaceBarPaneContent.setState((s) => ({ slots: { ...s.slots, [key]: node } }))
      return () =>
        useWorkspaceBarPaneContent.setState((s) =>
          s.slots[key] === node ? { slots: { ...s.slots, [key]: undefined } } : s
        )
    },
    [groupId, slot]
  )
}

/** Undefined for a slot whose strip isn't shown, such as in the tab strip style. */
export function useWorkspaceBarSlots(groupId: string): Record<SlotName, HTMLElement | undefined> {
  return useWorkspaceBarPaneContent(
    useShallow((s) => ({
      crumb: s.slots[slotKey(groupId, 'crumb')],
      status: s.slots[slotKey(groupId, 'status')]
    }))
  )
}

export function useWorkspaceBarActions(groupId: string | null): readonly WorkspaceBarAction[] {
  return useWorkspaceBarPaneContent((s) => (groupId ? s.actions[groupId] : undefined)) ?? NO_ACTIONS
}

/** Publishes the visible pane's menu rows; `run` always calls the latest render's handler. */
export function usePublishWorkspaceBarActions(
  groupId: string,
  actions: readonly WorkspaceBarAction[]
): void {
  const latest = useRef(actions)
  useEffect(() => {
    latest.current = actions
  })
  const shape = actions.map((a) => `${a.id}\0${a.label}\0${a.disabled === true}`).join('\n')
  useEffect(() => {
    const published = latest.current.map((action) => ({
      ...action,
      run: () => latest.current.find((entry) => entry.id === action.id)?.run()
    }))
    useWorkspaceBarPaneContent.setState((s) => ({
      actions: { ...s.actions, [groupId]: published }
    }))
    return () =>
      useWorkspaceBarPaneContent.setState((s) =>
        s.actions[groupId] === published ? { actions: { ...s.actions, [groupId]: undefined } } : s
      )
  }, [groupId, shape])
}
