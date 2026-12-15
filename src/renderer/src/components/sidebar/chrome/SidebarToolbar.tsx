import React from 'react'
import { SidebarAccountSwitcher } from './SidebarAccountSwitcher'
import { SidebarUpdateIconButton } from './SidebarUpdateIconButton'

const SidebarToolbar = React.memo(function SidebarToolbar(): React.JSX.Element {
  return (
    <div className="mt-auto shrink-0 border-t border-worktree-sidebar-border/90 bg-worktree-sidebar">
      <div data-sidebar-toolbar-row="" className="flex items-center gap-1 px-2 py-1.5">
        <SidebarAccountSwitcher />
        <SidebarUpdateIconButton />
      </div>
    </div>
  )
})

export default SidebarToolbar
