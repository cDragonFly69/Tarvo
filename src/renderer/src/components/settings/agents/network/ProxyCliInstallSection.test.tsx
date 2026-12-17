// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../../../shared/tavro-profiles/constants'
import type {
  ProxyCliInstallAgent,
  ProxyCliInstallEntry,
  ProxyCliInstallOperation,
  ProxyCliInstallSnapshot
} from '../../../../../../shared/network/proxy-cli-install'
import { useAppStore } from '@/store'
import {
  resetProxyCliInstallStoreForTesting,
  setProxyCliInstallSnapshotForPreview
} from '@/lib/agent-cli-install/proxy-cli-install-store'
import { ProxyCliInstallSection } from './ProxyCliInstallSection'
import { AgentInAppCliInstallControl } from '../../../agent-cli-install/AgentInAppCliInstallControl'

function entry(
  agent: ProxyCliInstallAgent,
  overrides: Partial<ProxyCliInstallEntry> = {}
): ProxyCliInstallEntry {
  return {
    agent,
    supported: true,
    unavailableReason: null,
    installed: false,
    installedVersion: null,
    program: null,
    operation: null,
    ...overrides
  }
}

function operation(overrides: Partial<ProxyCliInstallOperation> = {}): ProxyCliInstallOperation {
  return {
    id: 'op-1',
    phase: 'downloading',
    downloadedBytes: 12_345_678,
    totalBytes: 60_000_000,
    percent: 21,
    startedAt: 1,
    viaProxy: true,
    proxyLabel: 'http://***:***@proxy.corp.local:8080',
    ...overrides
  }
}

function snapshot(entries: ProxyCliInstallEntry[], revision = 1): ProxyCliInstallSnapshot {
  return { revision, entries }
}

function installProxyApi(initial: ProxyCliInstallSnapshot) {
  let listener: ((next: ProxyCliInstallSnapshot) => void) | null = null
  const install = vi.fn(async (agent: ProxyCliInstallAgent) => {
    const next = snapshot(
      initial.entries.map((candidate) =>
        candidate.agent === agent
          ? {
              ...candidate,
              operation: operation({
                phase: 'preparing',
                downloadedBytes: 0,
                totalBytes: null,
                percent: null
              })
            }
          : candidate
      ),
      initial.revision + 1
    )
    listener?.(next)
    return next
  })
  const cancel = vi.fn(async () => initial)
  const openUrl = vi.fn()
  const api = {
    getSnapshot: vi.fn(async () => initial),
    install,
    cancel,
    onSnapshotChanged: vi.fn((callback: (next: ProxyCliInstallSnapshot) => void) => {
      listener = callback
      return () => {
        listener = null
      }
    })
  }
  Object.assign(window, {
    api: {
      proxyCliInstall: api,
      shell: { openUrl }
    }
  })
  return {
    api,
    install,
    cancel,
    openUrl,
    emit: (next: ProxyCliInstallSnapshot) => listener?.(next)
  }
}

const refreshDetectedAgents = vi.fn(async () => [])
beforeEach(() => {
  resetProxyCliInstallStoreForTesting()
  refreshDetectedAgents.mockClear()
  useAppStore.setState({ refreshDetectedAgents } as never)
})

afterEach(() => {
  cleanup()
  resetProxyCliInstallStoreForTesting()
  useAppStore.setState(useAppStore.getInitialState(), true)
  Object.assign(window, { api: undefined })
})

describe('ProxyCliInstallSection', () => {
  it('shows the redacted proxy, downloads in-app, reports progress, and refreshes detection', async () => {
    const initial = snapshot([
      entry('claude'),
      entry('codex', { installed: true, installedVersion: '0.130.0' })
    ])
    const { emit, install, openUrl } = installProxyApi(initial)
    const settings = {
      ...getDefaultSettings('/home/test'),
      httpProxyUrl: 'http://alice:secret@proxy.corp.local:8080'
    }
    const { container, getByText } = render(<ProxyCliInstallSection settings={settings} />)
    await waitFor(() =>
      expect(container.querySelector('[data-proxy-cli-install-section]')).not.toBeNull()
    )
    const proxyLine = container.querySelector('[data-proxy-cli-install-proxy="configured"]')
    expect(proxyLine?.textContent).toContain('http://***:***@proxy.corp.local:8080')
    expect(container.textContent).not.toContain('secret')
    expect(getByText('Codex CLI')).toBeTruthy()

    const claudeRow = container.querySelector('[data-proxy-cli-install-agent="claude"]')!
    await act(async () => {
      fireEvent.click(claudeRow.querySelector('button')!)
    })
    expect(install).toHaveBeenCalledWith('claude')
    await waitFor(() =>
      expect(
        container
          .querySelector('[data-proxy-cli-install-agent="claude"]')
          ?.getAttribute('data-proxy-cli-install-status')
      ).toBe('active')
    )

    await act(async () => {
      emit(
        snapshot(
          [
            entry('claude', {
              operation: operation({
                phase: 'downloading',
                downloadedBytes: 12_345_678,
                totalBytes: 60_000_000,
                percent: 21
              })
            }),
            entry('codex', { installed: true, installedVersion: '0.130.0' })
          ],
          3
        )
      )
    })
    await waitFor(() =>
      expect(container.textContent).toContain('Downloading through proxy… 12.3 MB of 60.0 MB')
    )
    expect(container.querySelector('[role="progressbar"]')).not.toBeNull()

    await act(async () => {
      emit(
        snapshot(
          [
            entry('claude', {
              installed: true,
              installedVersion: '2.1.0',
              operation: operation({
                phase: 'succeeded',
                installedVersion: '2.1.0',
                finishedAt: 5
              })
            }),
            entry('codex', { installed: true, installedVersion: '0.130.0' })
          ],
          4
        )
      )
    })
    await waitFor(() => expect(container.textContent).toContain('Installed · 2.1.0'))
    expect(refreshDetectedAgents).toHaveBeenCalledWith(undefined, { userInitiated: false })
    expect(openUrl).not.toHaveBeenCalled()
  })

  it('shows a failed install reason and retries in-app without opening the browser', async () => {
    const failedEntry = entry('claude', {
      operation: operation({
        phase: 'failed',
        downloadedBytes: 0,
        totalBytes: null,
        percent: null,
        errorCode: 'downloadFailed',
        error: 'connect failed via http://***:***@proxy.corp.local:8080',
        finishedAt: 5
      })
    })
    const initial = snapshot([failedEntry])
    setProxyCliInstallSnapshotForPreview(initial)
    const { install, openUrl } = installProxyApi(initial)
    const settings = {
      ...getDefaultSettings('/home/test'),
      httpProxyUrl: 'http://alice:secret@proxy.corp.local:8080'
    }
    const { container, getByRole } = render(<ProxyCliInstallSection settings={settings} />)
    await waitFor(() => expect(container.textContent).toContain('The download failed.'))
    expect(container.textContent).toContain('http://***:***@proxy.corp.local:8080')
    expect(container.textContent).not.toContain('secret')
    const retry = getByRole('button', { name: 'Retry' })
    await act(async () => {
      fireEvent.click(retry)
    })
    expect(install).toHaveBeenCalledWith('claude')
    expect(openUrl).not.toHaveBeenCalled()
  })

  it('rejects unsupported or unsafe proxy URLs and keeps the install button disabled', async () => {
    const initial = snapshot([entry('claude')])
    const { install } = installProxyApi(initial)
    const settings = {
      ...getDefaultSettings('/home/test'),
      httpProxyUrl: 'socks4://alice:secret@proxy.corp.local:1080'
    }
    const { container, getByRole } = render(<ProxyCliInstallSection settings={settings} />)
    await waitFor(() =>
      expect(container.querySelector('[data-proxy-cli-install-proxy="invalid"]')).not.toBeNull()
    )
    expect(container.textContent).toContain('Use an http, https, socks5, or socks5h proxy URL.')
    expect(container.textContent).not.toContain('secret')
    const button = getByRole('button', { name: 'Install' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(install).not.toHaveBeenCalled()
  })

  it('shows the direct-network hint when no manual proxy is configured', async () => {
    const initial = snapshot([entry('claude')])
    installProxyApi(initial)
    const settings = getDefaultSettings('/home/test')
    const { container } = render(<ProxyCliInstallSection settings={settings} />)
    await waitFor(() =>
      expect(container.querySelector('[data-proxy-cli-install-proxy="direct"]')).not.toBeNull()
    )
    expect(container.textContent).toContain('No manual proxy is set.')
  })
})

describe('AgentInAppCliInstallControl', () => {
  it('starts the in-app install for agent catalog entries', async () => {
    const initial = snapshot([entry('codex')])
    setProxyCliInstallSnapshotForPreview(initial)
    const { install, openUrl } = installProxyApi(initial)
    const { getByRole } = render(<AgentInAppCliInstallControl agent="codex" />)
    await act(async () => {
      fireEvent.click(getByRole('button', { name: 'Install' }))
    })
    expect(install).toHaveBeenCalledWith('codex')
    expect(openUrl).not.toHaveBeenCalled()
  })

  it('renders nothing for unsupported agent identifiers', () => {
    setProxyCliInstallSnapshotForPreview(snapshot([]))
    installProxyApi(snapshot([]))
    const { container } = render(<AgentInAppCliInstallControl agent="aider" />)
    expect(container.textContent).toBe('')
  })
})
