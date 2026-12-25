import { useEffect, useState } from 'react'
import {
  EMPTY_SESSION_INSPECTOR,
  isSessionInspectorReport,
  type SessionInspectorQuery,
  type SessionInspectorReport
} from '../../../../../shared/session-inspector/session-inspector-types'
import { updatePublishedSessionInspector } from './session-inspector-store'

export function useSessionInspector(
  open: boolean,
  report: SessionInspectorReport | undefined,
  query: SessionInspectorQuery | undefined,
  ownerId: string
): SessionInspectorReport {
  const [loaded, setLoaded] = useState<{ key: string; report: SessionInspectorReport } | null>(null)
  const transcriptPath = query?.transcriptPath ?? ''
  const workspacePath = query?.workspacePath ?? ''
  const provider = query?.provider ?? ''
  const sessionId = query?.sessionId ?? ''
  const modelLabel = query?.modelLabel ?? ''
  const contextWindowTokens = query?.contextWindowTokens ?? 0
  const queryKey = `${provider}\0${sessionId}\0${workspacePath}\0${transcriptPath}\0${modelLabel}\0${contextWindowTokens}`

  useEffect(() => {
    setLoaded((current) => (current && current.key !== queryKey ? null : current))
  }, [queryKey])

  useEffect(() => {
    if (report || !open) {
      return undefined
    }
    const read = window.api?.sessionInspector?.getSessionInspector
    if (!read) {
      return undefined
    }
    let cancel = false
    void read({
      provider,
      sessionId: sessionId || undefined,
      workspacePath: workspacePath || undefined,
      transcriptPath: transcriptPath || undefined,
      modelLabel: modelLabel || undefined,
      contextWindowTokens: contextWindowTokens || undefined,
      timeZoneOffsetMinutes: -new Date().getTimezoneOffset()
    })
      .then((next) => {
        if (!cancel) {
          setLoaded({
            key: queryKey,
            report: isSessionInspectorReport(next) ? next : EMPTY_SESSION_INSPECTOR
          })
        }
      })
      .catch(() => {
        if (!cancel) {
          setLoaded({ key: queryKey, report: EMPTY_SESSION_INSPECTOR })
        }
      })
    return () => {
      cancel = true
    }
  }, [
    open,
    report,
    queryKey,
    transcriptPath,
    workspacePath,
    provider,
    sessionId,
    modelLabel,
    contextWindowTokens
  ])
  const matchedLoaded = loaded?.key === queryKey ? loaded.report : null
  const shown = report ?? matchedLoaded ?? EMPTY_SESSION_INSPECTOR
  useEffect(() => {
    updatePublishedSessionInspector(ownerId, shown)
  }, [ownerId, shown])
  return shown
}
