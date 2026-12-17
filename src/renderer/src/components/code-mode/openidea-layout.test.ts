import { readTheme, saveTheme } from './editor-themes'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initialTabsState, openTab, togglePin } from '@/vendor/openidea/editor/core/model/tabs'
import { persistLayout, restoreLayout } from './openidea-layout'
import type { CodeProjectSession } from './code-project-session'

const session = {
  executionHostId: 'local',
  worktreeId: 'wt',
  root: '/tmp/project'
} as CodeProjectSession

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear()
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('OpenIDEA layout persistence', () => {
  it('restores tabs, pins, expanded folders, tool and clamped ratio', () => {
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    let tabs = initialTabsState()
    const paneId = tabs.activePane
    tabs = openTab(tabs, paneId, { key: 'src/a.ts' }, { pinned: true }).state
    tabs = openTab(tabs, paneId, { key: 'src/b.ts' }, { activate: true }).state
    tabs = togglePin(
      tabs,
      paneId,
      tabs.panes[paneId].tabs.find((t) => t.input.key === 'src/b.ts')!.id
    )
    persistLayout(session, {
      tabs,
      expanded: new Set(['src', 'src/deep']),
      tool: 'text',
      treeRatio: 0.9
    })
    const restored = restoreLayout(session)
    expect(restored.expanded).toEqual(new Set(['src', 'src/deep']))
    expect(restored.tool).toBe('text')
    expect(restored.treeRatio).toBe(0.55)
    const pane = restored.tabs.panes[restored.tabs.activePane]
    expect(pane.tabs.map((tab) => [tab.input.key, tab.pinned])).toEqual([
      ['src/a.ts', true],
      ['src/b.ts', true]
    ])
  })

  it('falls back to an empty layout for traversal paths and non-finite ratios', () => {
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    const key = `tavro.openidea.v1.${JSON.stringify(['local', 'wt', '/tmp/project'])}`
    storage.setItem(
      key,
      JSON.stringify({ paths: ['../escape'], pinned: [], expanded: [], tool: null, treeRatio: 0.3 })
    )
    const fallback = restoreLayout(session)
    expect(fallback.tabs.panes[fallback.tabs.activePane].tabs).toEqual([])
    expect(fallback.tool).toBe('project')
    expect(fallback.treeRatio).toBe(0.25)
    storage.setItem(
      key,
      JSON.stringify({ paths: ['a.ts'], pinned: [], expanded: [], tool: 'files', treeRatio: null })
    )
    const restored = restoreLayout(session)
    expect(restored.tabs.panes[restored.tabs.activePane].tabs[0]?.input.key).toBe('a.ts')
    expect(restored.tool).toBe('files')
    expect(restored.treeRatio).toBe(0.25)
  })
})

it('restores explicit theme across system appearance changes and rejects unknown palettes', () => {
  const storage = memoryStorage()
  vi.stubGlobal('localStorage', storage)
  expect(readTheme(true)).toBe('One Dark Pro')
  expect(readTheme(false)).toBe('GitHub Light')
  saveTheme('Tokyo Night')
  expect(readTheme(false)).toBe('Tokyo Night')
  expect(() => saveTheme('unknown')).toThrow()
  expect(readTheme(true)).toBe('Tokyo Night')
})
