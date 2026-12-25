import type { SessionInspectorReport } from '../../../../../shared/session-inspector/session-inspector-types'

type DockSnapshot = { open: boolean }
type ReportSnapshot = { report: SessionInspectorReport | null }

let dock: DockSnapshot = { open: false }
let published: ReportSnapshot = { report: null }
const dockListeners = new Set<() => void>()
const reportListeners = new Set<() => void>()

export function getRequestInspectorDock(): DockSnapshot {
  return dock
}

export function subscribeRequestInspectorDock(listener: () => void): () => void {
  dockListeners.add(listener)
  return () => dockListeners.delete(listener)
}

export function setRequestInspectorDockOpen(open: boolean): void {
  if (dock.open === open) {
    return
  }
  dock = { open }
  for (const listener of dockListeners) {
    listener()
  }
}

export function getPublishedSessionInspector(): ReportSnapshot {
  return published
}

export function subscribePublishedSessionInspector(listener: () => void): () => void {
  reportListeners.add(listener)
  return () => reportListeners.delete(listener)
}

export function publishSessionInspector(report: SessionInspectorReport | null): void {
  if (published.report === report) {
    return
  }
  published = { report }
  for (const listener of reportListeners) {
    listener()
  }
}
