import { getDefaultSettings } from '../../../../../../shared/tavro-profiles/constants'
import type {
  ProxyCliInstallEntry,
  ProxyCliInstallOperation
} from '../../../../../../shared/network/proxy-cli-install'
import { serializeStructuredProxyConfig } from '../../../../../../shared/network/network-proxy'
import { setProxyCliInstallSnapshotForPreview } from '@/lib/agent-cli-install/proxy-cli-install-store'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { AgentNetworkProxySection } from './AgentNetworkProxySection'

function entry(
  overrides: Partial<ProxyCliInstallEntry> & Pick<ProxyCliInstallEntry, 'agent'>
): ProxyCliInstallEntry {
  return {
    supported: true,
    unavailableReason: null,
    installed: false,
    installedVersion: null,
    program: null,
    operation: null,
    ...overrides
  }
}

function operation(overrides: Partial<ProxyCliInstallOperation>): ProxyCliInstallOperation {
  return {
    id: 'op-1',
    phase: 'preparing',
    downloadedBytes: 0,
    totalBytes: null,
    percent: null,
    startedAt: 1,
    viaProxy: true,
    proxyLabel: 'http://proxy.corp.local:8080',
    ...overrides
  }
}

function snapshot(entries: ProxyCliInstallEntry[]) {
  return { revision: 3, entries }
}

const configuredProxy = 'http://proxy.corp.local:8080'
const configuredSettings = {
  ...getDefaultSettings('/home/fixture'),
  httpProxyUrl: configuredProxy,
  httpProxyBypassRules: 'localhost;127.0.0.1'
}

const mixedEntries = snapshot([
  entry({
    agent: 'claude',
    operation: operation({
      id: 'op-claude',
      phase: 'downloading',
      downloadedBytes: 42_600_000,
      totalBytes: 98_000_000,
      percent: 43
    })
  }),
  entry({
    agent: 'codex',
    installed: true,
    installedVersion: '0.130.0',
    program: '/home/fixture/.local/bin/codex',
    operation: operation({
      id: 'op-codex',
      phase: 'succeeded',
      finishedAt: 2,
      installedVersion: '0.130.0'
    })
  }),
  entry({
    agent: 'antigravity',
    operation: operation({
      id: 'op-agy',
      phase: 'failed',
      errorCode: 'downloadFailed',
      error: 'connect ETIMEDOUT via http://proxy.corp.local:8080',
      finishedAt: 3
    })
  }),
  entry({ agent: 'opencode' })
])

const directEntries = snapshot([
  entry({ agent: 'claude' }),
  entry({
    agent: 'codex',
    installed: true,
    installedVersion: '0.130.0',
    program: '/home/fixture/.local/bin/codex'
  }),
  entry({ agent: 'antigravity' }),
  entry({ agent: 'opencode' })
])

function stubProxyProbe(source: 'manual' | 'none', endpoint = configuredProxy): void {
  Object.assign(window.api.settings, {
    managedNetwork: {
      probeProxy: async () =>
        source === 'manual'
          ? {
              source: 'manual',
              endpoint,
              reachable: true,
              latencyMs: 18,
              detectedCandidate: null
            }
          : {
              source: 'none',
              endpoint: null,
              reachable: null,
              latencyMs: null,
              detectedCandidate: null
            }
    }
  })
}

const structuredProxySettings = {
  ...getDefaultSettings('/home/fixture'),
  httpProxyConfig: serializeStructuredProxyConfig({
    version: 1,
    defaultServer: {
      protocol: 'http',
      host: '127.0.0.1',
      port: 7897,
      username: 'alice',
      password: 'fixture-secret'
    },
    overrides: {
      https: { protocol: 'socks5', host: '127.0.0.1', port: 1080 }
    },
    proxyDnsViaSocks: true
  }),
  httpProxyUrl: 'http://alice:fixture-secret@127.0.0.1:7897',
  httpProxyBypassRules: '127.0.0.1;::1;localhost'
}

export const cliInstallProgress = defineFixture({
  width: 720,
  setup: () => {
    stubProxyProbe('manual')
    setProxyCliInstallSnapshotForPreview(mixedEntries)
  },
  render: () => <AgentNetworkProxySection settings={configuredSettings} />
})

export const cliInstallDirect = defineFixture({
  width: 720,
  setup: () => {
    stubProxyProbe('none')
    setProxyCliInstallSnapshotForPreview(directEntries)
  },
  render: () => (
    <AgentNetworkProxySection
      settings={{ ...getDefaultSettings('/home/fixture'), httpProxyUrl: '' }}
    />
  )
})

export const structuredProxy = defineFixture({
  width: 760,
  setup: () => {
    stubProxyProbe('manual', 'http://***:***@127.0.0.1:7897')
    setProxyCliInstallSnapshotForPreview(directEntries)
  },
  render: () => <AgentNetworkProxySection settings={structuredProxySettings} />
})
