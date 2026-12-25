import { useEffect, useState } from 'react'
import {
  EMPTY_SESSION_INSPECTOR,
  isSessionInspectorReport,
  type SessionInspectorQuery,
  type SessionInspectorReport
} from '../../../../../shared/session-inspector/session-inspector-types'
import { publishSessionInspector } from './session-inspector-store'

export function useSessionInspector(
  open: boolean,
  report: SessionInspectorReport | undefined,
  query: SessionInspectorQuery | undefined
): SessionInspectorReport {
  const [loaded, setLoaded] = useState<SessionInspectorReport | null>(null)
  const transcriptPath = query?.transcriptPath ?? ''
  const workspacePath = query?.workspacePath ?? ''
  const provider = query?.provider ?? ''
  const sessionId = query?.sessionId ?? ''
  const modelLabel = query?.modelLabel ?? ''
  const contextWindowTokens = query?.contextWindowTokens ?? 0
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
          setLoaded(isSessionInspectorReport(next) ? next : EMPTY_SESSION_INSPECTOR)
        }
      })
      .catch(() => {
        if (!cancel) {
          setLoaded(EMPTY_SESSION_INSPECTOR)
        }
      })
    return () => {
      cancel = true
    }
  }, [
    open,
    report,
    transcriptPath,
    workspacePath,
    provider,
    sessionId,
    modelLabel,
    contextWindowTokens
  ])
  const shown = report ?? loaded ?? EMPTY_SESSION_INSPECTOR
  useEffect(() => {
    publishSessionInspector(shown)
  }, [shown])
  return shown
}
