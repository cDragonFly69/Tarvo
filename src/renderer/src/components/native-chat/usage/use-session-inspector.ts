import { useEffect, useMemo, useState } from 'react'
import {
  EMPTY_SESSION_INSPECTOR,
  isSessionInspectorReport,
  type SessionInspectorQuery,
  type SessionInspectorReport
} from '../../../../../shared/session-inspector/session-inspector-types'
import { updatePublishedSessionInspector } from './session-inspector-store'

function buildLiveFallbackReport(query: SessionInspectorQuery | undefined): SessionInspectorReport {
  const usedTokens = query?.liveUsedTokens ?? 0
  if (usedTokens <= 0) {
    return EMPTY_SESSION_INSPECTOR
  }
  const windowTokens = query?.contextWindowTokens ?? 0
  const usedPercent =
    windowTokens > 0 ? Math.min(100, Math.round((usedTokens / windowTokens) * 100)) : 0
  const percent = windowTokens > 0 ? Math.round((usedTokens / windowTokens) * 1000) / 10 : 0
  const cacheReadTokens = query?.liveCacheReadTokens ?? 0
  const outputTokens = query?.liveOutputTokens ?? 0
  const cacheHitPercent =
    query?.liveCacheHitPercent ??
    (usedTokens > 0 ? Math.min(100, Math.round((cacheReadTokens / usedTokens) * 100)) : 0)
  const rollup = {
    inputTokens: usedTokens,
    outputTokens,
    reasoningTokens: 0,
    cacheReadTokens,
    cacheHitPercent,
    totalTokens: usedTokens + outputTokens
  }
  return {
    providerLabel: query?.provider ?? '',
    contextBreakdown: {
      modelLabel: query?.modelLabel ?? '',
      contextWindowTokens: windowTokens,
      usedTokens,
      usedPercent,
      segments: EMPTY_SESSION_INSPECTOR.contextBreakdown.segments.map((segment) =>
        segment.key === 'messages' ? { ...segment, tokens: usedTokens, percent } : segment
      )
    },
    sessionTotals: { ...rollup, requestCount: 1 },
    lastRequest: rollup,
    turns: []
  }
}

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
  const liveUsedTokens = query?.liveUsedTokens ?? 0
  const liveCacheReadTokens = query?.liveCacheReadTokens ?? 0
  const liveCacheHitPercent = query?.liveCacheHitPercent
  const liveOutputTokens = query?.liveOutputTokens ?? 0
  const liveDurationMs = query?.liveDurationMs ?? 0
  const queryKey = `${provider}\0${sessionId}\0${workspacePath}\0${transcriptPath}\0${modelLabel}\0${contextWindowTokens}\0${liveUsedTokens}\0${liveCacheReadTokens}\0${liveCacheHitPercent ?? ''}\0${liveOutputTokens}`

  const fallbackReport = useMemo(
    () =>
      buildLiveFallbackReport(
        liveUsedTokens > 0
          ? {
              provider,
              modelLabel,
              contextWindowTokens,
              liveUsedTokens,
              liveCacheReadTokens,
              liveCacheHitPercent,
              liveOutputTokens,
              liveDurationMs
            }
          : undefined
      ),
    [
      provider,
      modelLabel,
      contextWindowTokens,
      liveUsedTokens,
      liveCacheReadTokens,
      liveCacheHitPercent,
      liveOutputTokens,
      liveDurationMs
    ]
  )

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
      timeZoneOffsetMinutes: -new Date().getTimezoneOffset(),
      liveUsedTokens: liveUsedTokens || undefined,
      liveCacheReadTokens: liveCacheReadTokens || undefined,
      liveCacheHitPercent,
      liveOutputTokens: liveOutputTokens || undefined,
      liveDurationMs: liveDurationMs || undefined
    })
      .then((next) => {
        if (!cancel) {
          const valid = isSessionInspectorReport(next) ? next : null
          const hasData = valid && (valid.contextBreakdown.usedTokens > 0 || valid.turns.length > 0)
          setLoaded({
            key: queryKey,
            report: hasData ? valid : fallbackReport
          })
        }
      })
      .catch(() => {
        if (!cancel) {
          setLoaded({ key: queryKey, report: fallbackReport })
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
    contextWindowTokens,
    liveUsedTokens,
    liveCacheReadTokens,
    liveCacheHitPercent,
    liveOutputTokens,
    liveDurationMs,
    fallbackReport
  ])
  const matchedLoaded = loaded?.key === queryKey ? loaded.report : null
  const shown = report ?? matchedLoaded ?? fallbackReport
  useEffect(() => {
    updatePublishedSessionInspector(ownerId, shown)
  }, [ownerId, shown])
  return shown
}
