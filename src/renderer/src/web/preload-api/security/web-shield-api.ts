import {
  DEFAULT_SHIELD_SETTINGS,
  SHIELD_HEALTH_STALE_AFTER_MS,
  SHIELD_VM_ISOLATION_NOTICE,
  type ShieldApi,
  type ShieldSettings,
  type ShieldSnapshot
} from '../../../../../shared/security/shield-types'

export function createWebShieldApi(): ShieldApi {
  let settings: ShieldSettings = {
    ...DEFAULT_SHIELD_SETTINGS,
    nodes: [],
    bindings: []
  }
  const listeners = new Set<(snapshot: ShieldSnapshot) => void>()

  const snapshot = (): ShieldSnapshot => ({
    settings: {
      ...settings,
      nodes: settings.nodes.map((n) => ({ ...n })),
      bindings: settings.bindings.map((b) => ({ ...b }))
    },
    health: null,
    ...(settings.isolationTier === 'vm-isolation'
      ? { vmIsolationNotice: SHIELD_VM_ISOLATION_NOTICE }
      : {})
  })

  const notify = (): ShieldSnapshot => {
    const next = snapshot()
    for (const listener of listeners) {
      listener(next)
    }
    return next
  }

  const vmRuntime = {
    available: false,
    backend: 'none',
    version: null,
    vmName: null,
    state: 'missing',
    installHint: '请使用 macOS 桌面端'
  } as const
  return {
    probeShieldVmRuntime: async () => ({ ...vmRuntime }),
    bootstrapShieldVm: async () => ({ ...vmRuntime }),
    autoConfigureShieldProxy: async () => ({
      ok: false,
      snapshot: snapshot(),
      message: 'Web 客户端不支持自动识别本机代理'
    }),
    launchShieldVmApp: async () => ({
      ok: false,
      vmRuntime: { ...vmRuntime },
      message: '请使用 macOS 桌面端启动虚拟环境'
    }),
    setupShieldVmIsolation: async () => ({
      runId: 'web-unsupported',
      active: false,
      step: 'failed',
      stepIndex: 1,
      totalSteps: 3,
      message: '请使用 macOS 桌面端开启完全隔离',
      error: '请使用 macOS 桌面端开启完全隔离',
      vmRuntime: { ...vmRuntime },
      updatedAt: Date.now()
    }),
    getShieldVmSetupProgress: async () => null,
    openShieldVmInstallPage: async () => {
      const url = 'https://orbstack.dev/download'
      if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer')
      }
      return { ok: true, url }
    },
    getShieldSnapshot: async () => snapshot(),
    updateShieldSettings: async (patch) => {
      settings = { ...settings, ...patch }
      return notify()
    },
    upsertShieldNode: async (node) => {
      const exists = settings.nodes.some((n) => n.id === node.id)
      settings = {
        ...settings,
        nodes: exists
          ? settings.nodes.map((n) => (n.id === node.id ? node : n))
          : [...settings.nodes, node]
      }
      return notify()
    },
    deleteShieldNode: async (nodeId) => {
      settings = {
        ...settings,
        nodes: settings.nodes.filter((n) => n.id !== nodeId),
        bindings: settings.bindings.filter((b) => b.nodeId !== nodeId)
      }
      return notify()
    },
    testShieldNode: async (nodeId) => ({
      ok: false,
      nodeId,
      error: 'Web 客户端不支持本地代理探测'
    }),
    bindShieldAccount: async (binding) => {
      const exists = settings.bindings.some(
        (b) => b.agent === binding.agent && b.accountKey === binding.accountKey
      )
      settings = {
        ...settings,
        bindings: exists
          ? settings.bindings.map((b) =>
              b.agent === binding.agent && b.accountKey === binding.accountKey ? binding : b
            )
          : [...settings.bindings, binding]
      }
      return notify()
    },
    clearShieldTrustedExit: async (target) => {
      settings = {
        ...settings,
        bindings: settings.bindings.map((b) =>
          b.agent === target.agent && b.accountKey === target.accountKey
            ? { agent: b.agent, accountKey: b.accountKey, nodeId: b.nodeId }
            : b
        )
      }
      return notify()
    },
    probeShieldHealth: async () => ({
      vmRuntime: { ...vmRuntime },
      probedAt: Date.now(),
      staleAfterMs: SHIELD_HEALTH_STALE_AFTER_MS,
      dnsLeak: false,
      ipv6Leak: false,
      seatbeltAvailable: false,
      killSwitchReady: false,
      driftDetected: false
    }),
    reclaimShieldVmMemory: async () => ({
      ...snapshot(),
      vmMemoryReclaim: {
        state: 'idle',
        message: '请使用 macOS 桌面端释放虚拟环境内存'
      }
    }),
    exportRedactedShieldReport: async () => ({
      generatedAt: new Date().toISOString(),
      markdown: '# Tavro Shield 脱敏诊断报告\n- Web 客户端模式',
      summary: {
        enabled: settings.enabled,
        isolationTier: settings.isolationTier,
        nodeCount: settings.nodes.length,
        bindingCount: settings.bindings.length,
        seatbeltAvailable: false,
        blockedCount: 0
      }
    }),
    onShieldSnapshotChange: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}
