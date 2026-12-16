import { defineFixture } from '../../../component-fixtures/component-fixture'
import { FloatingTerminalToggleButton } from './FloatingTerminalToggleButton'
import { FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEY } from './floating-terminal-trigger-position'

function WorkspaceCanvas({ open }: { open: boolean }): React.JSX.Element {
  return (
    <div className="relative h-[860px] w-full overflow-hidden bg-background">
      <div className="flex h-10 items-center border-b border-border px-4 text-xs text-muted-foreground">
        Workspace · main
      </div>
      <div className="space-y-2 p-4 text-sm text-foreground">
        <p>
          Right-side workspace content keeps the bottom-right corner free for the floating launcher.
        </p>
        <p className="text-muted-foreground">
          The launcher stays 8px from the right edge and 6px from the bottom edge.
        </p>
      </div>
      <FloatingTerminalToggleButton open={open} onToggle={() => {}} />
    </div>
  )
}

export const defaultCorner = defineFixture({
  width: 1272,
  setup: () => window.localStorage.removeItem(FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEY),
  render: () => <WorkspaceCanvas open={false} />
})

export const openCorner = defineFixture({
  width: 1272,
  setup: () => window.localStorage.removeItem(FLOATING_TERMINAL_TRIGGER_POSITION_STORAGE_KEY),
  render: () => <WorkspaceCanvas open />
})
