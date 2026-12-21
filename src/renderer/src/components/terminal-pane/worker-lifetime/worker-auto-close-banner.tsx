import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { workerKeepOpenLabel } from '@/runtime/agent-orchestration/worker-auto-close'
import type { Translate } from '@/i18n/use-translate'
import {
  formatWorkerAutoCloseCountdown,
  WORKER_AUTO_CLOSE_GRACE_MS,
  type WorkerAutoCloseState
} from '../../../../../shared/orchestration/workers/worker-auto-close'
import type { PaneTopBannerProps } from '../appearance/pane-top-banner/PaneTopWarningBanner'
import { BoundWorkerTitle } from './BoundWorkerTitle'

export type WorkerAutoCloseCopy = {
  title: ReactNode
  countdown: string | null
  announcement: string
  progress: number | undefined
}

/** The countdown copy a terminal banner and a chat lifecycle pill share. */
export function workerAutoCloseCopy(
  state: Exclude<WorkerAutoCloseState, { kept: true }>,
  nowMs: number,
  t: Translate,
  environmentId: string | null = null
): WorkerAutoCloseCopy {
  const countdown =
    state.closesAt === null ? null : formatWorkerAutoCloseCountdown(state.closesAt, nowMs)
  const title = state.boundTo ? (
    <BoundWorkerTitle boundTo={state.boundTo} countdown={countdown} environmentId={environmentId} />
  ) : countdown === null ? (
    t(
      'components.orchestration.workerAutoClose.bannerRunning',
      'Closes {{minutes}} min after finishing',
      { minutes: Math.round(WORKER_AUTO_CLOSE_GRACE_MS / 60_000) }
    )
  ) : (
    t(
      'components.orchestration.workerAutoClose.bannerFinished',
      'Finished · closes in {{countdown}}',
      { countdown }
    )
  )
  return {
    title,
    countdown,
    // Why empty while running: one live node that mounts empty is announced reliably when finishing
    // fills it; a pre-filled or re-mounted region may be skipped. The ticking countdown stays outside it.
    announcement:
      state.closesAt === null
        ? ''
        : t(
            'components.orchestration.workerAutoClose.bannerFinishedStatus',
            'Worker finished · closes soon'
          ),
    progress:
      state.closesAt === null
        ? undefined
        : (Date.parse(state.closesAt) - nowMs) / WORKER_AUTO_CLOSE_GRACE_MS
  }
}

/** A temporary orchestration worker's banner, the same in a terminal and a chat; null once kept open. */
export function workerAutoCloseBannerProps(
  state: WorkerAutoCloseState | null,
  nowMs: number,
  keepOpen: () => void,
  t: Translate,
  environmentId: string | null = null
): PaneTopBannerProps | null {
  if (!state || state.kept) {
    return null
  }
  const copy = workerAutoCloseCopy(state, nowMs, t, environmentId)
  return {
    announcement: copy.announcement,
    tone: 'quiet',
    title: copy.title,
    progress: copy.progress,
    actionPlacement: 'start',
    primaryAction: (
      // Why ghost, not ghost-muted: beside the muted title it must read as the action; a terminal pane recolours it to its surface.
      <Button type="button" variant="ghost" size="xs-compact" onClick={keepOpen}>
        {workerKeepOpenLabel(t)}
      </Button>
    )
  }
}
