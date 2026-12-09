import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useWorktreeActivityStatus } from './use-worktree-activity-status'
import { laneStatusWithLineage } from '../surface/worktree-card-lineage-lane-status'
import { useWorktreeCardLineageLaneStatus } from '../surface/worktree-card-title-status'

/** Compact text prompt on a bot worker line when an agent is blocked waiting for user confirmation. */
export function WorktreeCardLineAttentionBadge({
  worktreeId
}: {
  worktreeId: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const lineageStatus = useWorktreeCardLineageLaneStatus()
  const status = laneStatusWithLineage(useWorktreeActivityStatus(worktreeId), lineageStatus)
  if (status !== 'permission') {
    return null
  }
  return (
    <span
      data-worktree-line-needs-you=""
      className="shrink-0 rounded bg-status-warning/15 px-1.5 py-0.5 text-2xs leading-none font-medium text-status-warning-text"
    >
      {t('workspace.activity.needsActionShort', 'Needs action')}
    </span>
  )
}
