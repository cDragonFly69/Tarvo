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
): { inspector: SessionInspectorReport; failed: boolean } {
  const [loaded, setLoaded] = useState<{
    query: SessionInspectorQuery
    report: SessionInspectorReport | null
  } | null>(null)
  useEffect(() => {
    const read = window.api?.sessionInspector?.getSessionInspector
    if (report || !open || !read || !query || !(query.sessionId || query.transcriptPath)) {
      return
    }
    let cancelled = false
    void read({ ...query, timeZoneOffsetMinutes: -new Date().getTimezoneOffset() })
      .then((next) => {
        if (!cancelled) {
          setLoaded({ query, report: isSessionInspectorReport(next) ? next : null })
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          console.error('Could not load session request details', error)
          setLoaded({ query, report: null })
        }
      })
    return () => {
      cancelled = true
    }
  }, [open, report, query])
  const matched = loaded && loaded.query === query ? loaded.report : undefined
  const inspector = report ?? matched ?? EMPTY_SESSION_INSPECTOR
  useEffect(() => {
    updatePublishedSessionInspector(ownerId, inspector)
  }, [ownerId, inspector])
  return { inspector, failed: !report && matched === null }
}
