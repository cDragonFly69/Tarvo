import { useRef } from 'react'
import { TabBarQuickCommandsButton } from '../../tab-bar/quick-commands/TabBarQuickCommandsButton'
import { TabGroupPaneActionsMenu } from './TabGroupPaneActionsMenu'

/** The tab strip style's actions beside the tabs. */
export function TabStripPaneTools({
  worktreeId,
  groupId,
  isFocused,
  onCloseGroup
}: {
  worktreeId: string
  groupId: string
  isFocused: boolean
  /** Only a split pane has actions of its own. */
  onCloseGroup?: () => void
}): React.JSX.Element {
  const quickCommandsSlotRef = useRef<HTMLDivElement>(null)
  return (
    <>
      {/* Why: drop an action whole (and from Tab order) once it can't fit beside the tab floor and "+", never leave a clipped focus target.
                    175 = 40 tab + 44 "+" with margin + 8 padding + 47 quick-command trigger + 2 gap + 32 pane actions + 2 slack; 126 = 40 + 44 + 8 + 32 + 2.
                    A pinned bot Home beside other tabs adds a second 40px floor, so each threshold moves up 40 (215 and 166).
                    Narrow strips park it invisible at the pane's top-right edge instead of display:none, so the shortcut menu still has an anchor rect. */}
      <div
        ref={quickCommandsSlotRef}
        data-tab-strip-quick-commands=""
        className="contents @max-[175px]/tab-strip:invisible @max-[175px]/tab-strip:absolute @max-[175px]/tab-strip:end-0 @max-[175px]/tab-strip:top-0 @max-[175px]/tab-strip:block group-has-[[data-pinned-home-with-strip]]/tab-strip-row:@max-[215px]/tab-strip:invisible group-has-[[data-pinned-home-with-strip]]/tab-strip-row:@max-[215px]/tab-strip:absolute group-has-[[data-pinned-home-with-strip]]/tab-strip-row:@max-[215px]/tab-strip:end-0 group-has-[[data-pinned-home-with-strip]]/tab-strip-row:@max-[215px]/tab-strip:top-0 group-has-[[data-pinned-home-with-strip]]/tab-strip-row:@max-[215px]/tab-strip:block"
      >
        <TabBarQuickCommandsButton
          worktreeId={worktreeId}
          groupId={groupId}
          isFocused={isFocused}
        />
      </div>
      {onCloseGroup ? (
        <div className="contents @max-[126px]/tab-strip:hidden group-has-[[data-pinned-home-with-strip]]/tab-strip-row:@max-[166px]/tab-strip:hidden">
          <TabGroupPaneActionsMenu
            isFocused={isFocused}
            onCloseGroup={onCloseGroup}
            worktreeId={worktreeId}
            groupId={groupId}
            quickCommandsSlotRef={quickCommandsSlotRef}
          />
        </div>
      ) : null}
    </>
  )
}
