import { ClockStatusSegment } from '../../status-bar/clock/ClockStatusSegment'
import { TabBarQuickCommandsButton } from '../quick-commands/TabBarQuickCommandsButton'
import { WorkspaceBarMenu } from './WorkspaceBarMenu'
import { WorkspaceBarSlot } from './WorkspaceBarSlot'

/** The compact top bar's right end: the pane's own state, the time, and More. */
export function WorkspaceBarTools({
  worktreeId,
  groupId,
  isFocused,
  showClock,
  onCloseGroup
}: {
  worktreeId: string
  groupId: string | null
  isFocused: boolean
  /** One strip shows the time, however many panes are split. */
  showClock: boolean
  onCloseGroup?: () => void
}): React.JSX.Element {
  return (
    <>
      {groupId ? (
        <>
          <WorkspaceBarSlot groupId={groupId} slot="status" />
          {/* Its shortcut opens it from here; More lists the same commands. */}
          <div className="invisible absolute end-0 top-0">
            <TabBarQuickCommandsButton
              compact
              worktreeId={worktreeId}
              groupId={groupId}
              isFocused={isFocused}
            />
          </div>
        </>
      ) : null}
      {showClock ? <ClockStatusSegment placement="top-bar" /> : null}
      <WorkspaceBarMenu worktreeId={worktreeId} groupId={groupId} onCloseGroup={onCloseGroup} />
    </>
  )
}
