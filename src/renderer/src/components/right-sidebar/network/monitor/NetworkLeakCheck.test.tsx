// @vitest-environment happy-dom

import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/app-shell/platform/renderer-app-platform', () => ({
  getRendererAppPlatform: () => 'darwin'
}))

import { NetworkLeakCheck } from './NetworkLeakCheck'
import { NetworkMonitorPanel } from './NetworkMonitorPanel'

afterEach(() => {
  cleanup()
  delete (window as { api?: unknown }).api
})

describe('NetworkLeakCheck single-line summary & network panel declutter', () => {
  it('renders a compact single-line summary by default and expands/collapses details on click', async () => {
    ;(window as { api?: unknown }).api = {
      networkMonitor: {
        checkNetworkLeaks: vi.fn().mockResolvedValue({ dnsLeak: false, ipv6Leak: false })
      }
    }

    const { container } = render(<NetworkLeakCheck />)
    await waitFor(() => {
      expect(container.querySelector('[data-network-leak-verdict]')?.textContent).toBe(
        'No leaks detected'
      )
    })

    expect(container.querySelector('[data-network-leak-details]')).toBeNull()

    const toggle = container.querySelector<HTMLButtonElement>('[data-network-leak-toggle]')
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle!)
    expect(toggle?.getAttribute('aria-expanded')).toBe('true')
    const details = container.querySelector('[data-network-leak-details]')
    expect(details).not.toBeNull()
    expect(details?.textContent).toContain('DNS · Normal')
    expect(details?.textContent).toContain('IPv6 · Normal')

    fireEvent.click(toggle!)
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-network-leak-details]')).toBeNull()
  })

  it('does not render the VM memory reclaim checkbox inside NetworkMonitorPanel', () => {
    const { container } = render(<NetworkMonitorPanel visible />)
    expect(container.querySelector('[data-testid="network-memory-reclaim"]')).toBeNull()
    expect(container.querySelector('[data-testid="network-auto-stop-vm"]')).toBeNull()
  })
})
