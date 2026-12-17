/** 环境检测的渲染层状态：读最新报告、跑检测、订阅主进程广播。 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  MuyuEnvironmentCheckItemId,
  MuyuEnvironmentCheckReport
} from '../../../../shared/muyu/environment-check/environment-check-types'

export type MuyuEnvironmentCheckState = {
  report: MuyuEnvironmentCheckReport | null
  checking: boolean
  error: string | null
  progress: number | null
  retrying?: MuyuEnvironmentCheckItemId
  check: (id?: MuyuEnvironmentCheckItemId) => void
}

export function useMuyuEnvironmentCheck(
  options: { autoCheck?: boolean } = {}
): MuyuEnvironmentCheckState {
  const autoCheck = options.autoCheck !== false
  const [report, setReport] = useState<MuyuEnvironmentCheckReport | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [retrying, setRetrying] = useState<MuyuEnvironmentCheckItemId>()
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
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

  return useMemo(
    () => ({
      progress,
      retrying,
      report,
      checking,
      error,
      check
    }),
    [progress, retrying, report, checking, error, check]
  )
}
