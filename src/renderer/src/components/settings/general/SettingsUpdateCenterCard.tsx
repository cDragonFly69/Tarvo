import { UpdateCenterPanel } from '@/components/status-bar/updates/UpdateCenterPanel'
import { useAgentCliUpdateCenterState } from '@/components/status-bar/updates/use-agent-cli-update-center-state'
import { openStartupChangelogCard } from '@/components/maintenance/update-card/startup-changelog-store'

/** Update center rendered inline on the Settings home, without a modal layer over the page. */
export function SettingsUpdateCenterCard({
  open,
  onClose
}: {
  open: boolean
  onClose?: () => void
}): React.JSX.Element | null {
  const state = useAgentCliUpdateCenterState(open, { forceCheckOnOpen: true })
  if (!open) {
    return null
  }
  return (
    <div
      data-settings-update-center-card=""
      className="overflow-hidden rounded-xl border border-border/60 bg-card/40 shadow-xs/5"
    >
      <UpdateCenterPanel
        state={state}
        onBeforeOpenSettings={onClose}
        onOpenChangelog={() => openStartupChangelogCard()}
      />
    </div>
  )
}
