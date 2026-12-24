// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { T3AgentProviderItem } from './T3AgentProvidersPanel'
import { T3AgentProvidersPanel } from './T3AgentProvidersPanel'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (key: string, fallback: string, options?: Record<string, unknown>) => {
    if (typeof fallback !== 'string') {
      return key
    }
    return fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
  }
}))

vi.mock('@/store/index', () => ({
  useAppStore: (selector: (state: { settingsNavigationTarget: null }) => unknown) =>
    selector({ settingsNavigationTarget: null })
}))

vi.mock('@/components/stats/t3-code/T3UsageModal', () => ({
  openT3UsageModal: vi.fn()
}))

const status = {
  key: 'ready' as const,
  headline: 'Ready'
}

function provider(id: T3AgentProviderItem['id'], label: string): T3AgentProviderItem {
  return {
    id,
    label,
    icon: <span />,
    matchesSearch: true,
    status,
    content: <p>{label} detail</p>
  }
}

const PROVIDERS = [
  provider('claude', 'Claude'),
  provider('codex', 'Codex'),
  provider('grok', 'Grok'),
  provider('cursor', 'Cursor')
]

function grokRows(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[data-slot="t3-provider-row"][data-provider-id="grok"]')
  )
}

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

describe('T3AgentProvidersPanel', () => {
  it('lists a selected hidden provider once and keeps the other-provider count in sync', () => {
    render(<T3AgentProvidersPanel ownerKey="owner-a" providers={PROVIDERS} />)

    expect(grokRows()).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Other providers (2)' }))
    expect(grokRows()).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Select Grok' }))

    expect(grokRows()).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Other providers (1)' })).toBeTruthy()
    expect(
      document.querySelector('[data-slot="t3-provider-row"][data-provider-id="cursor"]')
    ).toBeTruthy()
  })
})
