import React from 'react'
import { SidebarAccountSwitcher } from './SidebarAccountSwitcher'
import { SidebarTavroAccountMenu } from './SidebarTavroAccountMenu'

const SidebarToolbar = React.memo(function SidebarToolbar(): React.JSX.Element {
  return (
    <div data-sidebar-toolbar="" className="mt-auto shrink-0 bg-worktree-sidebar px-2 pt-1 pb-1">
      <div data-sidebar-toolbar-row="" className="flex min-h-9 items-center gap-1">
        <SidebarAccountSwitcher />
      </div>
      <SidebarTavroAccountMenu />
    </div>
  )
})
export default SidebarToolbar
