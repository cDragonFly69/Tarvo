import React from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { TooltipProvider } from '@/components/ui/tooltip'
import { worktreeWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import SidebarToolbar from './SidebarToolbar'

function SidebarFooter({ width }: { width: number }): React.JSX.Element {
  return (
    <TooltipProvider>
      <div className="flex h-[120px] items-end" style={{ paddingLeft: 24 }}>
        <div
          data-sidebar-content-shell=""
          className="relative flex h-full flex-col overflow-hidden bg-worktree-sidebar"
          style={{ width }}
        >
          <div className="relative mt-auto shrink-0">
            <SidebarToolbar />
          </div>
        </div>
        <div className="h-full flex-1 bg-background" />
      </div>
    </TooltipProvider>
  )
}

export const workspaceIcons = defineFixture({
  width: 280,
  store: {
    activeView: 'terminal',
    activeWorktreeId: 'fixture-workspace',
    activeWorkspaceKey: worktreeWorkspaceKey('fixture-workspace'),
    activeWorkspaceExecutionHostId: 'local'
  },
  render: () => (
    <div className="bg-worktree-sidebar">
      <SidebarToolbar />
    </div>
  )
})

export const footerDefault = defineFixture({
  width: 520,
  render: () => <SidebarFooter width={256} />
})
