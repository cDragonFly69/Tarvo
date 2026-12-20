// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SidebarModeSlider } from '@/components/code-mode/SidebarModeSlider'
import { useCodeMode } from '@/components/code-mode/code-project-session'
import { SidebarBrandTitle } from './SidebarBrandTitle'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k })
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string, opts?: Record<string, unknown>) => {
    if (!d) {
      return _k
    }
    return d.replace(/\{\{(\w+)\}\}/g, (_, key) => String(opts?.[key] ?? ''))
  }
}))

vi.mock('@/components/code-mode/code-project-session', async () => {
  const { create } = await import('zustand')
  type ModeState = { visible: boolean; openingFolder: boolean }
  const useCodeMode = create<ModeState>(() => ({ visible: false, openingFolder: false }))
  return {
    useCodeMode,
    toggleCodeMode: () => {
      const current = useCodeMode.getState()
      useCodeMode.setState({ visible: !current.visible })
    }
  }
})

vi.mock('@/store/index', () => ({
  useAppStore: (selector: (s: { updateSettings: () => void }) => unknown) =>
    selector({ updateSettings: vi.fn() })
}))

function renderChrome() {
  return render(
    <TooltipProvider>
      <SidebarModeSlider />
      <SidebarBrandTitle />
    </TooltipProvider>
  )
}

describe('Sidebar mode slider and dynamic brand title', () => {
  beforeEach(() => {
    useCodeMode.setState({ visible: false, openingFolder: false })
  })
  afterEach(() => {
    cleanup()
  })

  it('switches between two icon options and updates the brand title in step', () => {
    const { container } = renderChrome()
    const title = () => container.querySelector('.titlebar-app-name')?.textContent
    const slider = () => container.querySelector('[data-code-mode-slider]')
    const conversation = container.querySelector<HTMLButtonElement>(
      '[data-code-mode-option="conversation"]'
    )!
    const code = container.querySelector<HTMLButtonElement>('[data-code-mode-option="code"]')!

    expect(slider()?.classList.contains('h-6')).toBe(true)
    expect(slider()?.className).toContain('[-webkit-app-region:no-drag]')
    expect(title()).toBe('Tavro')
    expect(slider()?.getAttribute('data-code-mode-active')).toBe('conversation')
    expect(conversation.getAttribute('aria-label')).toBe('Tavro conversation mode')
    expect(code.getAttribute('aria-label')).toBe('TCode code mode')
    expect(conversation.getAttribute('aria-pressed')).toBe('true')
    expect(code.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelector('[data-code-mode-slider] svg')).not.toBeNull()

    fireEvent.click(code)
    expect(title()).toBe('TCode')
    expect(slider()?.getAttribute('data-code-mode-active')).toBe('code')
    expect(code.getAttribute('aria-pressed')).toBe('true')

    // Clicking the already-active half is a no-op.
    fireEvent.click(code)
    expect(title()).toBe('TCode')

    fireEvent.click(conversation)
    expect(title()).toBe('Tavro')
    expect(conversation.getAttribute('aria-pressed')).toBe('true')
  })
})
