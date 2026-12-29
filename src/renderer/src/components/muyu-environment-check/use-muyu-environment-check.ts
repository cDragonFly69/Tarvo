/** 环境检测的渲染层状态：读最新报告、跑检测、一键修复、一键恢复、订阅主进程广播。 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { translate as t } from '@/i18n/i18n'
import type {
  MuyuEnvironmentBackupSummary,
  MuyuEnvironmentCheckItemId,
  MuyuEnvironmentCheckReport,
  MuyuEnvironmentFixResult,
  MuyuEnvironmentRestoreFailure
} from '../../../../shared/muyu/environment-check/environment-check-types'
import { itemLabelKey } from './environment-check-copy'

export type MuyuRestoreSelection = MuyuEnvironmentCheckItemId | 'all'

export type MuyuEnvironmentCheckState = {
  report: MuyuEnvironmentCheckReport | null
  backups: MuyuEnvironmentBackupSummary[]
  checking: boolean
  fixing: boolean
  restoring: MuyuRestoreSelection | null
  error: string | null
  fixResult: MuyuEnvironmentFixResult | null
  restoreFailures: MuyuEnvironmentRestoreFailure[]
  progress: number | null
  retrying?: MuyuEnvironmentCheckItemId
  check: (id?: MuyuEnvironmentCheckItemId, resetStability?: boolean) => void
  fix: () => void
  restore: (id?: MuyuEnvironmentCheckItemId) => void
  dismissFixNotice: () => void
}

function itemName(id: MuyuEnvironmentCheckItemId): string {
  return t(itemLabelKey({ id }), id)
}

export function useMuyuEnvironmentCheck(
  options: { autoCheck?: boolean } = {}
): MuyuEnvironmentCheckState {
  const autoCheck = options.autoCheck !== false
  const [report, setReport] = useState<MuyuEnvironmentCheckReport | null>(null)
  const [backups, setBackups] = useState<MuyuEnvironmentBackupSummary[]>([])
  const [progress, setProgress] = useState<number | null>(null)
  const [retrying, setRetrying] = useState<MuyuEnvironmentCheckItemId>()
  const [checking, setChecking] = useState(false)
  const [fixing, setFixing] = useState(false)
  const [restoring, setRestoring] = useState<MuyuRestoreSelection | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fixResult, setFixResult] = useState<MuyuEnvironmentFixResult | null>(null)
  const [restoreFailures, setRestoreFailures] = useState<MuyuEnvironmentRestoreFailure[]>([])
  const mountedRef = useRef(true)
  const requestRef = useRef(0)
  const actionLockRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    const api = window.api?.environmentCheck
    if (!api) {
      return
    }
    const stop = api.onIpStabilityProgress(({ completed, total, running }) =>
      setProgress(running && total ? completed / total : null)
    )
    const unsubscribe = api.onChanged((next) => {
      if (next) {
        setReport(next)
      }
    })
    void api
      .backups?.()
      .then((next) => {
        if (mountedRef.current) {
          setBackups(next)
        }
      })
      .catch(() => undefined)
    return () => {
      stop()
      unsubscribe()
    }
  }, [])

  const check = useCallback((id?: MuyuEnvironmentCheckItemId, resetStability = false) => {
    const api = window.api?.environmentCheck
    if (!api) {
      return
    }
    const token = ++requestRef.current
    setChecking(true)
    setRetrying(id)
    setFixResult(null)
    setRestoreFailures([])
    setError(null)
    void (resetStability ? api.resetIpStability().then(() => api.run(id)) : api.run(id))
      .then((next) => {
        if (mountedRef.current && token === requestRef.current) {
          setReport(next)
        }
      })
      .catch((cause: unknown) => {
        if (mountedRef.current && token === requestRef.current) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      })
      .finally(() => {
        if (mountedRef.current && token === requestRef.current) {
          setChecking(false)
          setRetrying(undefined)
        }
      })
  }, [])

  const fix = useCallback(() => {
    const api = window.api?.environmentCheck
    if (!api || actionLockRef.current) {
      return
    }
    actionLockRef.current = true
    setFixing(true)
    setError(null)
    setRestoreFailures([])
    void api
      .fix()
      .then((result) => {
        if (mountedRef.current) {
          setReport(result.report)
          setFixResult(result)
          setBackups(result.backups ?? [])
        }
      })
      .catch((cause: unknown) => {
        if (mountedRef.current) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      })
      .finally(() => {
        actionLockRef.current = false
        if (mountedRef.current) {
          setFixing(false)
        }
      })
  }, [])

  const restore = useCallback((id?: MuyuEnvironmentCheckItemId) => {
    const api = window.api?.environmentCheck
    if (!api?.restore || actionLockRef.current) {
      return
    }
    actionLockRef.current = true
    setRestoring(id ?? 'all')
    setError(null)
    setRestoreFailures([])
    void api
      .restore(id)
      .then((result) => {
        if (!mountedRef.current) {
          return
        }
        setReport(result.report)
        setBackups(result.backups)
        setFixResult(null)
        setRestoreFailures(result.failures)
        if (result.failures.length > 0) {
          const first = result.failures[0]
          toast.error(
            t(
              'muyu.environmentCheck.restoreFailed',
              'Could not restore {{item}}. The backup is kept so you can retry.',
              { item: itemName(first.itemId) }
            ),
            { description: first.message }
          )
        } else if (result.restoredItems.length > 0) {
          toast.success(
            t(
              'muyu.environmentCheck.restoreDone',
              'Restored the original configuration for {{items}}.',
              { items: result.restoredItems.map(itemName).join(', ') }
            )
          )
        }
        if (result.requiresLogoutOrRestart) {
          toast.info(
            t(
              'muyu.environmentCheck.restartHint',
              'The preferred system language changed; other apps pick it up the next time they open.'
            )
          )
        }
      })
      .catch((cause: unknown) => {
        if (!mountedRef.current) {
          return
        }
        const message = cause instanceof Error ? cause.message : String(cause)
        setError(message)
        toast.error(
          t(
            'muyu.environmentCheck.restoreFailedGeneric',
            'Could not restore the original configuration: {{message}}',
            { message }
          )
        )
      })
      .finally(() => {
        actionLockRef.current = false
        if (mountedRef.current) {
          setRestoring(null)
        }
      })
  }, [])

  useEffect(() => {
    if (!autoCheck) {
      return
    }
    const api = window.api?.environmentCheck
    if (!api) {
      return
    }
    let cancelled = false
    const token = requestRef.current
    void api
      .latest()
      .then((latest) => {
        if (token !== requestRef.current) {
          return
        }
        if (cancelled || !mountedRef.current) {
          return
        }
        if (latest) {
          setReport(latest)
        } else {
          check()
        }
      })
      .catch(() => {
        if (!cancelled && token === requestRef.current) {
          check()
        }
      })
    return () => {
      cancelled = true
    }
  }, [autoCheck, check])

  const dismissFixNotice = useCallback(() => setFixResult(null), [])

  return useMemo(
    () => ({
      progress,
      retrying,
      report,
      backups,
      checking,
      fixing,
      restoring,
      error,
      fixResult,
      restoreFailures,
      check,
      fix,
      restore,
      dismissFixNotice
    }),
    [
      progress,
      retrying,
      report,
      backups,
      checking,
      fixing,
      restoring,
      error,
      fixResult,
      restoreFailures,
      check,
      fix,
      restore,
      dismissFixNotice
    ]
  )
}
