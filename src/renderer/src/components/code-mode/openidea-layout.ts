import { initialTabsState, openTab, type TabsState } from '@/vendor/openidea/editor/core/model/tabs'
import { assertWorkbenchRelativePath } from '../../../../shared/code-workbench/workbench-protocol'
import type { CodeProjectSession } from './code-project-session'

export type Tool = 'project' | 'files' | 'text'
export type Layout = {
  tabs: TabsState
  expanded: ReadonlySet<string>
  tool: Tool | null
  treeRatio: number
}

const MAX_PATHS = 64
const MAX_EXPANDED = 100

function storageKey(session: CodeProjectSession): string {
  return `tavro.openidea.v1.${JSON.stringify([
    session.executionHostId,
    session.worktreeId,
    session.root
  ])}`
}

function pathList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value) || value.length > limit) {
    throw new Error('Invalid OpenIDEA path list')
  }
  return value.map((path: unknown) => {
    assertWorkbenchRelativePath(path)
    if (!path || path.length > 4096 || path.includes('//')) {
      throw new Error('Invalid OpenIDEA path')
    }
    return path
  })
}

export function restoreLayout(session: CodeProjectSession): Layout {
  const empty: Layout = {
    tabs: initialTabsState(),
    expanded: new Set(),
    tool: 'project',
    treeRatio: 0.25
  }
  try {
    const raw = localStorage.getItem(storageKey(session))
    if (!raw) {
      return empty
    }
    const saved = JSON.parse(raw)
    const paths = pathList(saved.paths, MAX_PATHS)
    const pinned = new Set(pathList(saved.pinned, MAX_PATHS))
    const expanded = new Set(pathList(saved.expanded, MAX_EXPANDED))
    let tabs = empty.tabs
    for (const key of paths) {
      tabs = openTab(
        tabs,
        tabs.activePane,
        { key },
        { index: paths.length, pinned: pinned.has(key), activate: key === saved.active }
      ).state
    }
    const savedTool: unknown = saved.tool
    return {
      tabs,
      expanded,
      tool:
        savedTool === null
          ? null
          : savedTool === 'files' || savedTool === 'text'
            ? savedTool
            : 'project',
      treeRatio:
        typeof saved.treeRatio === 'number' && Number.isFinite(saved.treeRatio)
          ? Math.max(0.14, Math.min(0.55, saved.treeRatio))
          : empty.treeRatio
    }
  } catch (error) {
    console.warn('[TCode] Could not restore project layout', error)
    return empty
  }
}

export function persistLayout(session: CodeProjectSession, layout: Layout): void {
  const pane = layout.tabs.panes[layout.tabs.activePane]
  const active = pane.tabs.find((tab) => tab.id === pane.active)?.input.key
  const paths = pane.tabs.filter((tab) => !tab.preview).map((tab) => tab.input.key)
  const recent = paths.slice(-MAX_PATHS)
  if (active && paths.includes(active) && !recent.includes(active)) {
    recent[0] = active
  }
  try {
    localStorage.setItem(
      storageKey(session),
      JSON.stringify({
        paths: recent,
        active,
        pinned: pane.tabs
          .filter((tab) => tab.pinned)
          .map((tab) => tab.input.key)
          .slice(0, MAX_PATHS),
        expanded: [...layout.expanded].slice(0, MAX_EXPANDED),
        tool: layout.tool,
        treeRatio: layout.treeRatio
      })
    )
  } catch (error) {
    console.warn('[TCode] Could not persist project layout', error)
  }
}
