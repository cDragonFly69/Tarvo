// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import { useAppStore } from '@/store'
import { WorkerQuotaSwitchPolicySetting } from './WorkerQuotaSwitchPolicySetting'

beforeEach(() => {
  useAppStore.setState({ settingsSearchQuery: '' })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('WorkerQuotaSwitchPolicySetting', () => {
  it('offers the smart, auto and ask policies and persists the picked one', () => {
    const updateSettings = vi.fn()
    const settings = getDefaultSettings('/tmp')
    render(<WorkerQuotaSwitchPolicySetting settings={settings} updateSettings={updateSettings} />)
    expect(screen.getByText('Worker quota switch')).toBeTruthy()
    const smart = screen.getByRole('radio', { name: 'Smart (recommended)' })
    const auto = screen.getByRole('radio', { name: 'Always auto-switch' })
    const ask = screen.getByRole('radio', { name: 'Always ask me' })
    expect(smart.getAttribute('aria-checked')).toBe('true')
    expect(auto.getAttribute('aria-checked')).toBe('false')
    expect(ask.getAttribute('aria-checked')).toBe('false')
    expect(
      document.querySelector('[data-worker-quota-switch-policy-description]')?.textContent
    ).toContain('same engine')
    fireEvent.click(ask)
    expect(updateSettings).toHaveBeenCalledWith({ workerQuotaSwitchPolicy: 'ask' })
  })

  it('shows the saved auto policy and its description', () => {
    const settings = { ...getDefaultSettings('/tmp'), workerQuotaSwitchPolicy: 'auto' as const }
    render(<WorkerQuotaSwitchPolicySetting settings={settings} updateSettings={() => {}} />)
    expect(
      screen.getByRole('radio', { name: 'Always auto-switch' }).getAttribute('aria-checked')
    ).toBe('true')
    expect(
      document.querySelector('[data-worker-quota-switch-policy-description]')?.textContent
    ).toContain('any other available route')
  })
})
