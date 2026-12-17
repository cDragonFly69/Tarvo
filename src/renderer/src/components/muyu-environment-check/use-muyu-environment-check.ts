/** 环境检测的渲染层状态：读最新报告、跑检测、一键修复、订阅主进程广播。 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  MuyuEnvironmentCheckItemId,
  MuyuEnvironmentCheckReport,
  MuyuEnvironmentFixResult
} from '../../../../shared/muyu/environment-check/environment-check-types'

export type MuyuEnvironmentCheckState = {
  report: MuyuEnvironmentCheckReport | null
  checking: boolean
  fixing: boolean
  error: string | null
  fixResult: MuyuEnvironmentFixResult | null
  progress: number | null
  retrying?: MuyuEnvironmentCheckItemId
  check: (id?: MuyuEnvironmentCheckItemId) => void
  fix: () => void
  dismissFixNotice: () => void
}

export function useMuyuEnvironmentCheck(
  options: { autoCheck?: boolean } = {}
): MuyuEnvironmentCheckState {
  const autoCheck = options.autoCheck !== false
  const [report, setReport] = useState<MuyuEnvironmentCheckReport | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [retrying, setRetrying] = useState<MuyuEnvironmentCheckItemId>()
  const [checking, setChecking] = useState(false)
  const [fixing, setFixing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fixResult, setFixResult] = useState<MuyuEnvironmentFixResult | null>(null)
  const mountedRef = useRef(true)
  const requestRef = useRef(0)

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
    return () => {
      stop()
      unsubscribe()
    }
  }, [])

  const check = useCallback((id?: MuyuEnvironmentCheckItemId) => {
    const api = window.api?.environmentCheck
    if (!api) {
      return
    }
    const token = ++requestRef.current
    setChecking(true)
    setRetrying(id)
    setFixResult(null)
    setError(null)
    void api
      .run(id)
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
    if (!api) {
      return
    }
    setFixing(true)
    setError(null)
    void api
      .fix()
      .then((result) => {
        if (mountedRef.current) {
          setReport(result.report)
          setFixResult(result)
        }
      })
      .catch((cause: unknown) => {
        if (mountedRef.current) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      })
      .finally(() => {
        if (mountedRef.current) {
          setFixing(false)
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
      checking,
      fixing,
      error,
      fixResult,
      check,
      fix,
      dismissFixNotice
    }),
    [progress, retrying, report, checking, fixing, error, fixResult, check, fix, dismissFixNotice]
  )
}
