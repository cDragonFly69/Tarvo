import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { Toaster } from 'sonner'
import { TavroShieldChip } from '../../../src/renderer/src/components/native-chat/composer/shield/TavroShieldChip'
import { NetworkMonitorPanel } from '../../../src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel'
import { useAppStore } from '../../../src/renderer/src/store/index'
import './fixture.css'

const snapshot = {
  settings: {
    enabled: true,
    isolationTier: 'vm-isolation' as 'off' | 'seatbelt-standard' | 'vm-isolation',
    killSwitchEnabled: true,
    blockOnExitDrift: true,
    scrubEnvironment: true,
    blockPersonalPrivacyPaths: true,
    nodes: [
      {
        id: 'node-us',
        name: 'US West',
        protocol: 'socks5' as const,
        host: '127.0.0.1',
        port: 1080
      }
    ],
    bindings: []
  },
  health: {
    exitIp: '203.0.113.42',
    country: 'US',
    city: 'California',
    isp: 'Comcast',
    hosting: false,
    proxy: false,
    probedAt: Date.now(),
    staleAfterMs: 30 * 60 * 1000,
    dnsLeak: false,
    ipv6Leak: false,
    seatbeltAvailable: true,
    killSwitchReady: true,
    driftDetected: false,
    vmRuntime: {
      available: true,
      identityHostname: 'dev-abc123',
      networkMode: 'transparent-tun' as const,
      backend: 'orbstack' as const,
      version: '2.2.5',
      vmName: 'orbstack',
      state: 'running' as const,
      installHint: ''
    }
  }
}

const monitorSnapshot = {
  proxyClientName: 'FlClash',
  egress: {
    ip: '91.245.92.38',
    countryName: '美国',
    countryCode: 'US',
    ipTypeLabel: '原生住宅',
    grade: 'A'
  },
  totals: { blocked: 0, direct: 0 },
  agents: [
    {
      agent: 'grok',
      bytesTotal: 4 * 1024 * 1024,
      blockedCount: 0,
      directCount: 0,
      healthSegments: 9
    },
    {
      agent: 'antigravity',
      bytesTotal: 3 * 1024 * 1024,
      blockedCount: 0,
      directCount: 0,
      healthSegments: 8
    }
  ],
  recentConnections: [
    {
      domain: 'api.x.ai',
      agent: 'grok',
      routeType: 'proxied' as const,
      countryCode: 'US',
      count: 19,
      lastSeenAt: 4
    },
    {
      domain: 'cloudcode-pa.googleapis.com',
      agent: 'antigravity',
      routeType: 'proxied' as const,
      countryCode: 'US',
      count: 12,
      lastSeenAt: 3
    }
  ],
  updatedAt: 4
}

const listeners = new Set<(snap: typeof snapshot) => void>()

function App() {
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const rightSidebarTab = useAppStore((s) => s.rightSidebarTab)
  const [apiReady, setApiReady] = useState(false)

  useEffect(() => {
    ;(window as unknown as { api?: unknown }).api = {
      shield: {
        getShieldSnapshot: async () => ({
          ...snapshot,
          settings: { ...snapshot.settings }
        }),
        updateShieldSettings: async (patch: Partial<typeof snapshot.settings>) => {
          const prevVm =
            snapshot.settings.enabled && snapshot.settings.isolationTier === 'vm-isolation'
          Object.assign(snapshot.settings, patch)
          const nextVm =
            snapshot.settings.enabled && snapshot.settings.isolationTier === 'vm-isolation'
          const next = {
            ...snapshot,
            settings: { ...snapshot.settings },
            ...(prevVm !== nextVm
              ? {
                  environmentSwitch: {
                    target: nextVm ? ('container' as const) : ('host' as const),
                    recycledCount: 1,
                    deferredCount: 0
                  }
                }
              : {})
          }
          for (const listener of listeners) {
            listener(next)
          }
          return next
        },
        onShieldSnapshotChange: (listener: (snap: typeof snapshot) => void) => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        upsertShieldNode: async () => snapshot,
        deleteShieldNode: async () => snapshot,
        testShieldNode: async () => ({ nodeId: 'node-us', ok: true, latencyMs: 12 }),
        bindShieldAccount: async () => snapshot,
        clearShieldTrustedExit: async () => snapshot,
        probeShieldHealth: async () => snapshot.health,
        exportRedactedShieldReport: async () => ({ markdown: '# ok' }),
        probeShieldVmRuntime: async () => snapshot.health.vmRuntime,
        setupShieldVmIsolation: async () => ({ active: false }),
        getShieldVmSetupProgress: async () => null,
        autoConfigureShieldProxy: async () => ({ ok: true, snapshot }),
        launchShieldVmApp: async () => ({ ok: true, vmRuntime: snapshot.health.vmRuntime })
      },
      networkMonitor: {
        getNetworkMonitorSnapshot: async () => monitorSnapshot,
        refreshNetworkEgress: async () => monitorSnapshot,
        setNetworkMonitorActive: () => {},
        onNetworkMonitorUpdate: () => () => {}
      }
    }
    setApiReady(true)
  }, [])

  return (
    <main className="flex h-screen bg-background text-foreground">
      <Toaster position="top-center" richColors />
      <section className="flex flex-1 flex-col justify-between p-6">
        <div className="space-y-2">
          <div className="text-sm font-medium text-foreground">Grok 4.7 · 聊天会话</div>
          <div className="text-xs text-muted-foreground" data-testid="fixture-state">
            agent=grok · rightSidebarOpen={String(rightSidebarOpen)} · tab={rightSidebarTab}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3 shadow-xs">
          <div className="mb-3 text-xs text-muted-foreground">输入消息给 Grok…</div>
          <div className="flex items-center gap-2 border-t border-border/60 pt-2">
            <span className="rounded px-1.5 py-0.5 text-2xs text-muted-foreground">+</span>
            <span className="rounded px-1.5 py-0.5 text-2xs text-muted-foreground">权限</span>
            {apiReady ? <TavroShieldChip agent="grok" /> : null}
          </div>
        </div>
      </section>
      {rightSidebarOpen && rightSidebarTab === 'network' && (
        <aside
          className="flex w-[360px] shrink-0 flex-col border-l border-border"
          data-testid="fixture-network-sidebar"
        >
          <NetworkMonitorPanel visible />
        </aside>
      )}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
