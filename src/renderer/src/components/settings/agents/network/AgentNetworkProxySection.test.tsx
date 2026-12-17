// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../../../shared/tavro-profiles/constants'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import type { ProxyProbeResult } from '../../../../../../shared/network/network-proxy'
import { serializeStructuredProxyConfig } from '../../../../../../shared/network/network-proxy'
import { useAppStore } from '@/store'
import { resetProxyCliInstallStoreForTesting } from '@/lib/agent-cli-install/proxy-cli-install-store'
import { AgentNetworkProxySection } from './AgentNetworkProxySection'

const updateSettingsOrThrow = vi.fn(async (_updates: Partial<GlobalSettings>): Promise<void> => {})

function routeProbeResult(): ProxyProbeResult {
  return {
    source: 'none',
    endpoint: null,
    reachable: null,
    latencyMs: null,
    detectedCandidate: null
  }
}

function installProbe(probeProxy: ReturnType<typeof vi.fn>): void {
  Object.assign(window, {
    api: {
      settings: {
        managedNetwork: { probeProxy }
      }
    }
  })
}

beforeEach(() => {
  updateSettingsOrThrow.mockClear().mockResolvedValue(undefined)
  resetProxyCliInstallStoreForTesting()
  useAppStore.setState({
    updateSettingsOrThrow
  } as never)
})

afterEach(() => {
  cleanup()
  resetProxyCliInstallStoreForTesting()
  useAppStore.setState(useAppStore.getInitialState(), true)
  Object.assign(window, { api: undefined })
  window.localStorage.clear()
})

describe('AgentNetworkProxySection structured proxy form', () => {
  it('migrates a legacy proxy URL into the server table and masks credentials', async () => {
    const probeProxy = vi.fn(async () => routeProbeResult())
    installProbe(probeProxy)
    const settings = {
      ...getDefaultSettings('/home/test'),
      httpProxyUrl: 'http://alice:legacy-secret@proxy.corp.local:8080'
    }
    const { container, getByText } = render(<AgentNetworkProxySection settings={settings} />)

    for (const heading of ['URL protocol', 'Proxy protocol', 'Proxy server', 'Proxy port']) {
      expect(getByText(heading)).toBeTruthy()
    }
    expect(container.querySelector('[data-proxy-server-row="default"]')?.textContent).toContain(
      '(Default)'
    )
    const host = container.querySelector('[data-proxy-host="default"]') as HTMLInputElement
    const port = container.querySelector('[data-proxy-port="default"]') as HTMLInputElement
    expect(host.value).toBe('proxy.corp.local')
    expect(port.value).toBe('8080')
    expect(container.querySelector('[data-proxy-protocol="default"]')?.textContent).toContain(
      'HTTP'
    )
    const bypass = container.querySelector('[data-proxy-bypass-list]')! as HTMLTextAreaElement
    expect(bypass.value).toBe('127.0.0.1\n::1\nlocalhost')
    expect(container.textContent).not.toContain('legacy-secret')

    const authToggle = container.querySelector('[data-proxy-auth-toggle]')!
    expect(authToggle.getAttribute('data-auth-configured')).toBe('true')
    fireEvent.click(authToggle)
    const password = container.querySelector('[data-proxy-auth-password]') as HTMLInputElement
    expect(password.type).toBe('password')
    expect(password.value).toBe('legacy-secret')
    expect(container.textContent).not.toContain('legacy-secret')
  })

  it('renders structured SOCKS5 remote DNS, overrides and an explicitly cleared bypass list', async () => {
    const probeProxy = vi.fn(async () => routeProbeResult())
    installProbe(probeProxy)
    const httpProxyConfig = serializeStructuredProxyConfig({
      version: 1,
      defaultServer: {
        protocol: 'socks5',
        host: '127.0.0.1',
        port: 7897,
        username: '',
        password: ''
      },
      overrides: { http: { protocol: 'http', host: 'proxy.corp.local', port: 8080 } },
      proxyDnsViaSocks: true
    })
    const settings = {
      ...getDefaultSettings('/home/test'),
      httpProxyConfig,
      httpProxyUrl: 'socks5h://127.0.0.1:7897',
      httpProxyBypassRules: ''
    }
    const { container } = render(<AgentNetworkProxySection settings={settings} />)
    expect((container.querySelector('[data-proxy-host="default"]') as HTMLInputElement).value).toBe(
      '127.0.0.1'
    )
    expect((container.querySelector('[data-proxy-port="default"]') as HTMLInputElement).value).toBe(
      '7897'
    )
    expect(container.querySelector('[data-proxy-protocol="default"]')?.textContent).toContain(
      'SOCKS5'
    )
    expect(container.querySelector('[data-proxy-bypass-list]')?.getAttribute('value')).toBeNull()
    expect((container.querySelector('[data-proxy-bypass-list]') as HTMLTextAreaElement).value).toBe(
      ''
    )
    expect(container.querySelector('[data-proxy-advanced-panel]')).toBeNull()

    fireEvent.click(container.querySelector('[data-proxy-advanced-toggle]')!)
    await waitFor(() =>
      expect(container.querySelector('[data-proxy-advanced-panel]')).not.toBeNull()
    )
    expect((container.querySelector('[data-proxy-host="http"]') as HTMLInputElement).value).toBe(
      'proxy.corp.local'
    )
    expect((container.querySelector('[data-proxy-port="http"]') as HTMLInputElement).value).toBe(
      '8080'
    )
    expect(container.querySelector('[data-proxy-remote-dns]')?.getAttribute('data-state')).toBe(
      'checked'
    )
  })

  it('saves the structured profile, bypass list and remote-DNS setting and probes without credentials', async () => {
    const probeProxy = vi.fn(async (input?: { candidateUrl?: string }) => {
      if (input?.candidateUrl) {
        return {
          source: 'manual',
          endpoint: 'http://***:***@proxy.corp.local:8080',
          reachable: true,
          latencyMs: 12,
          detectedCandidate: null
        } satisfies ProxyProbeResult
      }
      return routeProbeResult()
    })
    installProbe(probeProxy)
    const settings = getDefaultSettings('/home/test')
    const { container, getByText } = render(<AgentNetworkProxySection settings={settings} />)

    fireEvent.change(container.querySelector('[data-proxy-host="default"]')!, {
      target: { value: 'proxy.corp.local' }
    })
    fireEvent.change(container.querySelector('[data-proxy-port="default"]')!, {
      target: { value: '8080' }
    })
    fireEvent.click(container.querySelector('[data-proxy-auth-toggle]')!)
    await waitFor(() =>
      expect(container.querySelector('[data-proxy-auth-username]')).not.toBeNull()
    )
    fireEvent.change(container.querySelector('[data-proxy-auth-username]')!, {
      target: { value: 'alice' }
    })
    fireEvent.change(container.querySelector('[data-proxy-auth-password]')!, {
      target: { value: 'p@ss' }
    })
    fireEvent.change(container.querySelector('[data-proxy-bypass-list]')!, {
      target: { value: 'localhost\n*.corp.local' }
    })

    await act(async () => {
      fireEvent.click(container.querySelector('[data-proxy-test-button]')!)
    })
    await waitFor(() =>
      expect(probeProxy).toHaveBeenCalledWith({ candidateUrl: 'http://proxy.corp.local:8080' })
    )
    expect(JSON.stringify(probeProxy.mock.calls)).not.toContain('p@ss')
    await waitFor(() =>
      expect(container.textContent).toContain(
        'TCP port reachable at http://***:***@proxy.corp.local:8080 (12 ms).'
      )
    )
    expect(container.textContent).not.toContain('p@ss')

    await act(async () => {
      fireEvent.click(container.querySelector('[data-proxy-apply-button]')!)
    })
    await waitFor(() => expect(updateSettingsOrThrow).toHaveBeenCalledTimes(1))
    const updates = updateSettingsOrThrow.mock.calls[0]![0]
    expect(updates.httpProxyUrl).toBe('http://alice:p%40ss@proxy.corp.local:8080')
    expect(updates.httpProxyBypassRules).toBe('localhost;*.corp.local')
    expect(JSON.parse(updates.httpProxyConfig ?? '')).toEqual({
      version: 1,
      defaultServer: {
        protocol: 'http',
        host: 'proxy.corp.local',
        port: 8080,
        username: 'alice',
        password: 'p@ss'
      },
      overrides: {},
      proxyDnsViaSocks: false
    })
    await waitFor(() => expect(getByText('Use proxy')).toBeTruthy())
  })

  it('rejects unsafe hosts without saving or sending credentials', async () => {
    const probeProxy = vi.fn(async () => routeProbeResult())
    installProbe(probeProxy)
    const settings = getDefaultSettings('/home/test')
    const { container } = render(<AgentNetworkProxySection settings={settings} />)

    fireEvent.change(container.querySelector('[data-proxy-host="default"]')!, {
      target: { value: 'proxy.corp.local; touch /tmp/pwned' }
    })
    fireEvent.change(container.querySelector('[data-proxy-port="default"]')!, {
      target: { value: '8080' }
    })
    await act(async () => {
      fireEvent.click(container.querySelector('[data-proxy-apply-button]')!)
    })
    await waitFor(() =>
      expect(container.querySelector('[data-proxy-form-error]')?.textContent).toContain(
        'Proxy server host contains unsupported characters.'
      )
    )
    expect(updateSettingsOrThrow).not.toHaveBeenCalled()
  })

  it('disables the manual proxy when the default row is cleared', async () => {
    const probeProxy = vi.fn(async () => routeProbeResult())
    installProbe(probeProxy)
    const settings = getDefaultSettings('/home/test')
    const { container } = render(<AgentNetworkProxySection settings={settings} />)

    await act(async () => {
      fireEvent.click(container.querySelector('[data-proxy-apply-button]')!)
    })
    await waitFor(() => expect(updateSettingsOrThrow).toHaveBeenCalledTimes(1))
    expect(updateSettingsOrThrow.mock.calls[0]![0]).toEqual({
      httpProxyConfig: '',
      httpProxyUrl: '',
      httpProxyBypassRules: '127.0.0.1;::1;localhost'
    })
  })
})
