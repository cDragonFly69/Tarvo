import { useWorkspaceBarSlotRef } from './workspace-bar-pane-content'

/** Where the group's visible pane places its own controls; it takes no room while empty. */
export function WorkspaceBarSlot({
  groupId,
  slot
}: {
  groupId: string
  slot: 'crumb' | 'status'
}): React.JSX.Element {
  const ref = useWorkspaceBarSlotRef(groupId, slot)
  return (
    <div
      ref={ref}
      data-workspace-bar-slot={slot}
      className={
        slot === 'crumb'
          ? 'my-auto flex min-w-0 max-w-[35%] items-center gap-1 empty:hidden [-webkit-app-region:no-drag]'
          : 'my-auto flex min-w-0 shrink-0 items-center gap-1 empty:hidden [-webkit-app-region:no-drag]'
      }
    />
  )
}
