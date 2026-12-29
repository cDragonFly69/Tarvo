import React from 'react'
import { SidebarTavroAccountMenu } from './SidebarTavroAccountMenu'

const SidebarToolbar = React.memo(function SidebarToolbar(): React.JSX.Element {
  return (
    <div
      data-sidebar-toolbar=""
      className="relative mt-auto flex shrink-0 flex-col bg-worktree-sidebar px-2 pt-1.5 pb-1.5"
    >
      <SidebarTavroAccountMenu />
    </div>
  )
})
export default SidebarToolbar
