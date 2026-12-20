import { useEffect } from 'react'
import { useAppStore } from '../store/index'
import { observeRendererLongTasks } from '../diagnostics/typing-latency/renderer-long-tasks'
import { logRendererStartupDiagnostic } from './startup-diagnostics'
import { notifyRendererInputReadyOnce } from './use-renderer-input-ready-signal'
import {
  evaluateStartupSessionRestored,
  findPrimaryTypingInput,
  type StartupInputSnapshot
} from './startup-time-to-type-readiness'

const PROBE_TIMEOUT_MS = 30_000
const LONG_TASK_REPORT_LIMIT = 5

function readStartupSnapshot(): StartupInputSnapshot {
  const state = useAppStore.getState()
  return {
    workspaceSessionReady: state.workspaceSessionReady,
    hydrationSucceeded: state.hydrationSucceeded,
    terminalStartupRestorationReady: state.terminalStartupRestorationReady,
    activeWorktreeId: state.activeWorktreeId,
    activeTabId: state.activeTabId,
    activeTabType: state.activeTabType
  }
}

function navigationTimings(): Record<string, number | null> {
  const entry = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined
  return {
    domContentLoadedMs: entry ? Math.round(entry.domContentLoadedEventEnd) : null,
    loadEventMs: entry ? Math.round(entry.loadEventEnd) : null
  }
}

/** Logs window independent renderer phases of "time to type" when startup diagnostics are enabled. */
export function useStartupTimeToTypeMetrics(): void {
  useEffect(() => {
    if (window.api?.app?.startupDiagnosticsEnabled !== true) {
      return
    }
    const startedAt = performance.now()
    let disposed = false
    let sessionRestored = false
    let composerReady = false
    const longTasks = observeRendererLongTasks()
    const flushLongTasks = (): void => {
      longTasks.flush()
      if (longTasks.tasks.length === 0) {
        return
      }
      const slowest = [...longTasks.tasks]
        .sort((a, b) => b.durationMs - a.durationMs)
        .slice(0, LONG_TASK_REPORT_LIMIT)
        .map((task) => ({
          startMs: Math.round(task.startTime),
          durationMs: Math.round(task.durationMs),
          scripts: task.scripts.map((script) => script.sourceURL).filter(Boolean)
        }))
      logRendererStartupDiagnostic('startup-long-tasks', {
        source: longTasks.source,
        count: longTasks.tasks.length,
        slowest
      })
    }
    const stop = (): void => {
      if (disposed) {
        return
      }
      disposed = true
      observer.disconnect()
      unsubscribeStore()
      document.removeEventListener('focusin', check, true)
      window.removeEventListener('resize', check)
      window.clearTimeout(timeout)
      longTasks.dispose()
    }
    const check = (): void => {
      if (disposed) {
        return
      }
      const snapshot = readStartupSnapshot()
      if (!sessionRestored) {
        const restored = evaluateStartupSessionRestored(document, snapshot)
        if (restored) {
          sessionRestored = true
          logRendererStartupDiagnostic('session_restored', {
            surface: restored.surface,
            activeTabId: restored.activeTabId,
            activeTabType: snapshot.activeTabType,
            probeElapsedMs: Math.round(performance.now() - startedAt),
            ...navigationTimings()
          })
        }
      }
      if (!composerReady) {
        const input = findPrimaryTypingInput(document, snapshot.activeTabType)
        if (input) {
          composerReady = true
          notifyRendererInputReadyOnce()
          logRendererStartupDiagnostic('composer_time_to_type', {
            surface: input.surface,
            tagName: input.tagName,
            tabIndex: input.tabIndex,
            activeElementMatched: input.activeElementMatched,
            mountedXtermCount: document.querySelectorAll('.xterm').length,
            probeElapsedMs: Math.round(performance.now() - startedAt),
            ...navigationTimings()
          })
        }
      }
      if (sessionRestored && composerReady) {
        flushLongTasks()
        stop()
      }
    }
    const observer = new MutationObserver(check)
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'inert',
        'disabled',
        'contenteditable',
        'aria-hidden',
        'hidden',
        'class',
        'style'
      ]
    })
    const unsubscribeStore = useAppStore.subscribe(check)
    document.addEventListener('focusin', check, true)
    window.addEventListener('resize', check)
    const timeout = window.setTimeout(() => {
      flushLongTasks()
      logRendererStartupDiagnostic('startup-metrics-timeout', {
        sessionRestored,
        composerReady,
        elapsedMs: Math.round(performance.now() - startedAt)
      })
      stop()
    }, PROBE_TIMEOUT_MS)
    check()
    return stop
  }, [])
}
