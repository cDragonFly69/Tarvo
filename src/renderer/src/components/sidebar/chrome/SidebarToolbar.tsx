import React from 'react'
import { SidebarApprovalBar } from '../approval-bar/SidebarApprovalBar'
import { SidebarTavroAccountMenu } from './SidebarTavroAccountMenu'

const SidebarToolbar = React.memo(function SidebarToolbar(): React.JSX.Element {
  return (
    <div
      data-sidebar-toolbar=""
      className="relative mt-auto flex shrink-0 flex-col border-t border-worktree-sidebar-border/60 bg-worktree-sidebar px-2 py-0.5"
    >
      <SidebarApprovalBar />
      <SidebarTavroAccountMenu />
    </div>
  )
})
export default SidebarToolbar
