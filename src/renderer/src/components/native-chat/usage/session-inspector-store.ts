import type { SessionInspectorReport } from '../../../../../shared/session-inspector/session-inspector-types'

type DockSnapshot = { open: boolean; ownerId: string | null }
type ReportSnapshot = { report: SessionInspectorReport | null }

let dock: DockSnapshot = { open: false, ownerId: null }
let published: ReportSnapshot = { report: null }
const dockListeners = new Set<() => void>()
const reportListeners = new Set<() => void>()

function notifyDock(): void {
  for (const listener of dockListeners) {
    listener()
  }
}

function notifyReport(): void {
  for (const listener of reportListeners) {
    listener()
  }
}

export function getRequestInspectorDock(): DockSnapshot {
  return dock
}

export function subscribeRequestInspectorDock(listener: () => void): () => void {
  dockListeners.add(listener)
  return () => dockListeners.delete(listener)
}

export function setRequestInspectorDockOpen(open: boolean): void {
  if (dock.open === open && (open || dock.ownerId === null)) {
    return
  }
  dock = { open, ownerId: open ? dock.ownerId : null }
  notifyDock()
}

export function openRequestInspector(ownerId: string, report: SessionInspectorReport): void {
  const reportChanged = published.report !== report
  const dockChanged = !dock.open || dock.ownerId !== ownerId
  published = { report }
  dock = { open: true, ownerId }
  if (reportChanged) {
    notifyReport()
  }
  if (dockChanged) {
    notifyDock()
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
  notifyReport()
}

export function updatePublishedSessionInspector(
  ownerId: string,
  report: SessionInspectorReport
): void {
  if (!dock.open || dock.ownerId !== ownerId || published.report === report) {
    return
  }
  published = { report }
  notifyReport()
}
