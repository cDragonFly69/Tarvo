// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback?: string) => fallback ?? _key
}))

vi.mock('@/hooks/theme/use-document-dark-theme', () => ({
  useDocumentDarkTheme: () => false
}))

vi.mock('./CodeCommands', () => ({ CodeCommands: () => null }))

vi.mock('./CodeModeToolbar', () => ({
  ProjectToolbar: ({ children }: { children: React.ReactNode }) => (
    <div data-code-mode-brand-row="">{children}</div>
  )
}))

vi.mock('@/app-shell/chrome/TitlebarLeftControls', () => ({
  TitlebarLeftControls: () => <div data-titlebar-fake="" />
}))

vi.mock('./DatabaseExplorer', () => ({ DatabaseExplorer: () => <div data-database="" /> }))
vi.mock('./GitChanges', () => ({ GitChanges: () => <div data-git-changes="" /> }))
vi.mock('./ProjectTools', () => ({
  ProjectTree: () => <div data-project-tree="" />,
  ProjectSearch: () => <div data-project-search="" />
}))
vi.mock('./OpenIdeaEditor', () => ({ OpenIdeaEditor: () => <div data-openidea-editor="" /> }))
vi.mock('@/vendor/openidea/workbench/EditorArea', () => ({
  EmptyEditor: () => <div data-empty-editor="" />
}))
vi.mock('./use-code-project-guards', () => ({ useCodeProjectGuards: () => {} }))
vi.mock('./code-navigation', () => ({ bindCodeNavigation: () => () => {} }))
vi.mock('./use-code-project-changes', () => ({ useCodeProjectChanges: () => {} }))
vi.mock('./use-code-actions', () => ({
  useCodeActions: () => ({
    files: vi.fn(),
    text: vi.fn(),
    saveAll: vi.fn(),
    terminal: vi.fn(),
    close: vi.fn(),
    revert: vi.fn()
  })
}))
vi.mock('./project-runtime-operations', () => ({
  projectFiles: () => ({
    request: async () => []
  })
}))

vi.mock('./code-project-session', async () => {
  const { create } = await import('zustand')
  const useCodeMode = create(() => ({
    session: null,
    visible: true,
    dirtyCount: 0,
    dirtyFiles: [],
    latestPath: null,
    openingFolder: false,
    switchingProject: false,
    conversationsOpen: false,
    editorRatio: 0.62,
    conversationDock: null
  }))
  return { useCodeMode }
})

vi.mock('./EditorTabs', () => ({
  EditorTabs: () => <div data-editor-tabs="" />,
  ToolButton: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  )
}))

vi.mock('./openidea-documents', async () => {
  const { create } = await import('zustand')
  const { initialTabsState } = await import('@/vendor/openidea/editor/core/model/tabs')
  return {
    createDocuments: () => ({
      store: create(() => ({
        tabs: initialTabsState(),
        current: undefined,
        dirty: new Set<string>(),
        errors: new Map<string, string>(),
        loading: false,
        pending: new Set<string>()
      })),
      model: () => undefined,
      start: () => () => {},
      refresh: vi.fn(),
      open: vi.fn(),
      activate: vi.fn(),
      pin: vi.fn(),
      edit: vi.fn(),
      reload: vi.fn(),
      replace: vi.fn()
    })
  }
})

vi.mock('./CodeConversationPanel', async () => {
  const { usePortalContainer } = await import('@/components/ui/portal-container-context')
  return {
    CodeConversationPanel: () => {
      const container = usePortalContainer()
      return (
        <div
          data-code-conversations=""
          data-portal-host={container?.hasAttribute('data-code-mode') ? 'themed' : 'unset'}
        />
      )
    }
  }
})

import CodeModeHost from './CodeModeHost'
import { useCodeMode } from './code-project-session'
import { workbenchPalette } from './editor-themes'

const session = {
  id: 'code-session-1',
  name: 'repo',
  root: '/tmp/repo-1',
  worktreeId: 'wt-project',
  executionHostId: 'local',
  source: 'workspace',
  context: { target: { kind: 'local' }, connectionId: null, worktreeId: 'wt-project' },
  assertCurrent: () => {}
}

function renderHost() {
  useCodeMode.setState({ session: session as never, visible: true, conversationsOpen: false })
  return render(<CodeModeHost layout={{ activeView: 'terminal' } as never} />)
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  document.documentElement.removeAttribute('data-tcode-theme-kind')
  document.documentElement.removeAttribute('style')
  useCodeMode.setState({ session: null, visible: false })
})

describe('TCode container theme application', () => {
  it('applies dark theme variables to the TCode container only and shares them with portals', () => {
    localStorage.setItem('tavro.tcode.scheme', 'One Dark Pro')
    const { container } = renderHost()
    const root = container.querySelector<HTMLElement>('[data-code-mode]')!
    const palette = workbenchPalette('One Dark Pro')

    expect(root.dataset.tcodeThemeKind).toBe('dark')
    expect(root.style.getPropertyValue('--background')).toBe(palette.surface)
    expect(root.style.getPropertyValue('--foreground')).toBe(palette.text)
    expect(root.style.getPropertyValue('--editor-surface')).toBe(palette.editor)
    expect(root.style.getPropertyValue('--border')).toBe(palette.border)
    expect(root.style.getPropertyValue('--tcode-sidebar')).toBe(palette.sidebar)
    expect(root.style.getPropertyValue('--tcode-header')).toBe(palette.header)
    expect(root.style.getPropertyValue('--tcode-statusbar')).toBe(palette.statusbar)
    expect(root.style.getPropertyValue('--tcode-popover')).toBe(palette.popover)
    expect(root.style.getPropertyValue('--tcode-scrollbar')).toBe(palette.scrollbar)
    expect(root.style.colorScheme).toBe('dark')
    expect(root.dataset.openidea).toBe('')
    expect(root.querySelector('[data-code-conversations]')?.getAttribute('data-portal-host')).toBe(
      'themed'
    )
    expect(document.documentElement.hasAttribute('data-tcode-theme-kind')).toBe(false)
    expect(document.documentElement.style.getPropertyValue('--tcode-surface')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--background')).toBe('')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('switches every variable when the theme selector changes and keeps the app root untouched', () => {
    const { container } = renderHost()
    const root = container.querySelector<HTMLElement>('[data-code-mode]')!
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Code theme"]')!

    expect(root.dataset.tcodeThemeKind).toBe('light')
    expect(select.value).toBe('GitHub Light')

    fireEvent.change(select, { target: { value: 'Tokyo Night' } })
    const night = workbenchPalette('Tokyo Night')
    expect(root.dataset.tcodeThemeKind).toBe('dark')
    expect(root.style.getPropertyValue('--background')).toBe(night.surface)
    expect(root.style.getPropertyValue('--tcode-editor')).toBe(night.editor)
    expect(root.style.getPropertyValue('--accent')).toBe(night.accent)
    expect(root.style.colorScheme).toBe('dark')

    fireEvent.change(select, { target: { value: 'GitHub Light' } })
    const light = workbenchPalette('GitHub Light')
    expect(root.dataset.tcodeThemeKind).toBe('light')
    expect(root.style.getPropertyValue('--background')).toBe(light.surface)
    expect(root.style.getPropertyValue('--foreground')).toBe(light.text)
    expect(root.style.getPropertyValue('--tcode-editor')).toBe(light.editor)
    expect(root.style.colorScheme).toBe('light')
    expect(document.documentElement.style.getPropertyValue('--tcode-editor')).toBe('')
    expect(localStorage.getItem('tavro.tcode.scheme')).toBe('GitHub Light')
  })

  it('renders the app-mode fallback theme for a removed saved selection', () => {
    localStorage.setItem('tavro.tcode.scheme', 'Removed Theme')
    const { container } = renderHost()
    const root = container.querySelector<HTMLElement>('[data-code-mode]')!
    const palette = workbenchPalette('GitHub Light')
    expect(root.dataset.tcodeThemeKind).toBe('light')
    expect(root.style.getPropertyValue('--tcode-surface')).toBe(palette.surface)
    expect(container.querySelector<HTMLSelectElement>('select')?.value).toBe('GitHub Light')
  })
})
