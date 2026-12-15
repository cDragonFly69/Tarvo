import { useCallback, useEffect, useRef, useState } from 'react'
import { useAppStore } from '@/store/index'
import { agentCliUpdateHostTarget } from '@/store/slices/runtime-host-updates/agent-cli-updates'
import { useAgentCliUpdateGroups } from '@/components/agent-cli-update/use-agent-cli-update-groups'
import type { AgentCliUpdateAgent } from '../../../../../shared/agent-launch/installation/agent-cli-update'
import {
  agentCliUpdateBusy,
  agentCliUpdateStartable,
  runAgentCliUpdateRow,
  type AgentCliUpdateGroup
} from './AgentCliUpdateList'

const LOCAL_TARGET = { kind: 'local' } as const
const EMPTY_RESTART_AGENTS: readonly AgentCliUpdateAgent[] = []

// A CLI the user updated in a terminal clears once its host is asked again.
async function checkGroupsNow(
  groups: readonly AgentCliUpdateGroup[],
  force: boolean
): Promise<void> {
  const { checkAgentCliUpdatesOnOpen, forceCheckAgentCliUpdates } = useAppStore.getState()
  const runCheck = force ? forceCheckAgentCliUpdates : checkAgentCliUpdatesOnOpen
  if (groups.length === 0) {
    await runCheck(LOCAL_TARGET)
    return
  }
  await Promise.all(groups.map((group) => runCheck(agentCliUpdateHostTarget(group.hostKey))))
}

export function useAgentCliUpdateCenterState(
  open: boolean,
  options?: { forceCheckOnOpen?: boolean }
) {
  const forceCheckOnOpen = options?.forceCheckOnOpen === true
  const groups = useAgentCliUpdateGroups()
  const updateStatus = useAppStore((s) => s.updateStatus)
  const localInstalled = useAppStore((s) => s.agentCliUpdates.get('')?.installed)
  const restartRequiredAgents = useAppStore(
    (s) => s.agentCliUpdates.get('')?.restartRequiredAgents ?? EMPTY_RESTART_AGENTS
  )
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null)
  const [appVersion, setAppVersion] = useState<string | null>(null)
  const wasOpenRef = useRef(false)
  const checkSequenceRef = useRef(0)

  useEffect(() => {
    let active = true
    void window.api?.updater
      ?.getVersion?.()
      .then((version) => {
        if (active && typeof version === 'string' && version.trim()) {
          setAppVersion(version.trim())
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const handleCheckNow = useCallback(
    async (force: boolean) => {
      const sequence = ++checkSequenceRef.current
      const isCurrent = (): boolean => checkSequenceRef.current === sequence
      setChecking(true)
      setCheckError(null)
      const startedAt = Date.now()
      const failures: string[] = []
      const recordFailure = (error: unknown): void => {
        const message = error instanceof Error ? error.message : String(error)
        if (!failures.includes(message)) {
          failures.push(message)
        }
      }
      const checkApp = force
        ? Promise.resolve()
            .then(() => window.api?.updater?.check?.({}))
            .catch(recordFailure)
        : Promise.resolve()
      return Promise.all([checkGroupsNow(groups, force).catch(recordFailure), checkApp])
        .then(async () => {
          if (!isCurrent()) {
            return
          }
          if (failures.length > 0) {
            setCheckError(failures.join(' · '))
          }
          if (force) {
            const remaining = 350 - (Date.now() - startedAt)
            if (remaining > 0) {
              await new Promise<void>((resolve) => window.setTimeout(resolve, remaining))
            }
          }
          if (isCurrent()) {
            setLastCheckedAt(Date.now())
          }
        })
        .finally(() => {
          if (isCurrent()) {
            setChecking(false)
          }
        })
    },
    [groups]
  )

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false
      checkSequenceRef.current += 1
      setChecking(false)
      setCheckError(null)
      return
    }
    if (wasOpenRef.current) {
      return
    }
    wasOpenRef.current = true
    void handleCheckNow(forceCheckOnOpen)
  }, [open, handleCheckNow, forceCheckOnOpen])

  const rows = groups.flatMap((group) => group.rows)
  const cliBusy = rows.some(agentCliUpdateBusy)
  const cliFailed = rows.some((row) => row.run?.phase === 'failed')

  const retryableAppError =
    updateStatus.state === 'error' &&
    Boolean(updateStatus.version) &&
    updateStatus.retryable !== false
  const appDownloading = updateStatus.state === 'downloading'
  const appInstalling = updateStatus.state === 'downloaded' && updateStatus.installing === true
  const appReady =
    updateStatus.state === 'downloaded' ||
    (retryableAppError && updateStatus.retryAction === 'install')
  const appAvailable = updateStatus.state === 'available' && !updateStatus.externallyManaged
  const hasAppUpdate = appAvailable || appDownloading || appReady || retryableAppError

  const busy = cliBusy || appDownloading || appInstalling
  const failed = cliFailed || retryableAppError
  const totalUpdateCount = rows.length + (hasAppUpdate ? 1 : 0)

  const handleUpdateAll = (): void => {
    rows.filter(agentCliUpdateStartable).forEach(runAgentCliUpdateRow)
  }

  const handleDownloadAppUpdate = (): void => {
    void window.api?.updater?.download?.({ installAfterDownload: true })
  }

  const handleInstallAppUpdate = (): void => {
    void window.api?.updater?.quitAndInstall?.()
  }

  const handleRestartApp = (): void => {
    void window.api?.app?.relaunch?.()
  }

  return {
    appVersion,
    updateStatus,
    groups,
    rows,
    installed: localInstalled ?? [],
    restartRequiredAgents,
    checking,
    checkError,
    lastCheckedAt,
    busy,
    cliBusy,
    failed,
    cliFailed,
    hasAppUpdate,
    totalUpdateCount,
    handleCheckNow,
    handleUpdateRow: runAgentCliUpdateRow,
    handleUpdateAll,
    handleDownloadAppUpdate,
    handleInstallAppUpdate,
    handleRestartApp
  }
}
