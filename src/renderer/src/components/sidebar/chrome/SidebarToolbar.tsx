import React from 'react'
import { SidebarAccountSwitcher } from './SidebarAccountSwitcher'
import { SidebarTavroAccountMenu } from './SidebarTavroAccountMenu'

const SidebarToolbar = React.memo(function SidebarToolbar(): React.JSX.Element {
  return (
    <div
      data-sidebar-toolbar=""
      className="mt-auto flex shrink-0 flex-col gap-2 bg-worktree-sidebar px-2 pt-1.5 pb-1.5"
    >
      <div data-sidebar-toolbar-row="" className="flex items-center gap-1 empty:hidden">
        <SidebarAccountSwitcher />
      </div>
      <SidebarTavroAccountMenu />
    </div>
  )
})
export default SidebarToolbar
