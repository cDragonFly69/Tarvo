import type { App } from 'electron'
import * as nodeHttp from 'node:http'
import { join } from 'node:path'
import {
  CAPTURE_PROXY_NO_PROXY,
  MANAGED_PROXY_LOOPBACK
} from '../../../shared/network/network-proxy'
import type { CaptureChannelKey } from './capture-channels'
import { NetworkService, type ManagedNetworkSource } from './network-service'
import { proxyEndpointEnvironment } from './proxy-environment'
import {
  NetworkRequestObserver,
  type NetworkRequestEvent,
  type NetworkRequestDetails
} from './network-request-observer'
import { sessionProxyUsesCapture } from '../capture-session-coverage'
import { findSessionProxyApplicationState } from '../proxy-session-application-state'
import type { ProxySession } from '../electron-default-proxy-session'
import {
  getOrCreateNetworkMonitorService,
  installManagedNetworkMonitorTap
} from '../../security/network-monitor/network-monitor-tap'
import {
  installNetworkLifecycleGuard,
  type NetworkLifecyclePowerMonitor
} from './network-lifecycle-guard'

type ObservedSession = ProxySession
const requestObservers = new WeakMap<ObservedSession, NetworkRequestObserver>()

export function observeSessionNetworkRequest(
  session: ObservedSession,
  source: 'app' | 'browser' | 'claude',
  event: NetworkRequestEvent,
  details: NetworkRequestDetails
): void {
  const network = desktopNetwork
  if (!network) {
    return
  }
  let observer = requestObservers.get(session)
  if (!observer) {
    observer = new NetworkRequestObserver(
      network.monitor,
      source,
      async (url) => {
        const revision = findSessionProxyApplicationState(session)?.tail
        const route = await session.resolveProxy(url)
        if (findSessionProxyApplicationState(session)?.tail !== revision) {
          throw Object.assign(new Error('Proxy policy changed during observation.'), {
            code: 'PROXY_POLICY_CHANGED'
          })
        }
        return route
      },
      () =>
        !sessionProxyUsesCapture(findSessionProxyApplicationState(session), (value) =>
          network.ownsEndpoint(value)
        )
    )
    requestObservers.set(session, observer)
  }
  observer.record(event, details)
}

export function closeSessionNetworkObservation(session: ObservedSession): void {
  requestObservers.get(session)?.close()
  requestObservers.delete(session)
}

let desktopNetwork: NetworkService | undefined
let captureStartup: Promise<void> | null = null
let registeredPowerMonitor: NetworkLifecyclePowerMonitor | undefined
let pendingAttachLifecycleGuard: (() => void) | undefined

export function setManagedNetworkPowerMonitor(
  powerMonitor: NetworkLifecyclePowerMonitor | undefined
): void {
  registeredPowerMonitor = powerMonitor
  if (powerMonitor && pendingAttachLifecycleGuard) {
    pendingAttachLifecycleGuard()
  }
}

/** Start the loopback capture listeners once; failures degrade to direct connections, never block sends. */
async function ensureCaptureProxyStarted(): Promise<NetworkService | undefined> {
  if (!desktopNetwork) {
    return undefined
  }
  if (!captureStartup) {
    captureStartup = desktopNetwork
      .start()
      .catch((error) => {
        console.warn('[managed-network] Local capture proxy could not start:', error)
      })
      .finally(() => {
        captureStartup = null
      })
  }
  await captureStartup
  return desktopNetwork
}

export function configureManagedNetworkDesktop(app: App, profileRoot: string): void {
  const network = new NetworkService(join(profileRoot, 'managed-network-settings.json'))
  desktopNetwork = network
  installManagedNetworkMonitorTap(network)
  const claudeProtected = network.claudeProxyMode === 'proxy' || network.claudeProxyMode === 'auto'
  if (network.protectionActive || claudeProtected) {
    // Prevent QUIC UDP and WebRTC STUN from bypassing HTTP proxies in strict or Claude-protected modes.
    app.commandLine.appendSwitch('disable-quic')
    app.on('web-contents-created', (_, contents) => {
      contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
    })
  }
  if (network.protectionActive) {
    // Blink prefetch uses the process DNS resolver outside session proxy rules.
    app.commandLine.appendSwitch(
      'host-resolver-rules',
      'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE [::1], EXCLUDE localhost, EXCLUDE *.localhost'
    )
  }
  let lifecycleGuardDisposed = false
  let disposeLifecycleGuard: (() => void) | undefined
  const attachLifecycleGuard = (): void => {
    if (lifecycleGuardDisposed || disposeLifecycleGuard || desktopNetwork !== network) {
      return
    }
    if (!registeredPowerMonitor) {
      pendingAttachLifecycleGuard = attachLifecycleGuard
      return
    }
    pendingAttachLifecycleGuard = undefined
    disposeLifecycleGuard = installNetworkLifecycleGuard({
      network,
      powerMonitor: registeredPowerMonitor,
      reverifyEgress: () => getOrCreateNetworkMonitorService().refreshEgress()
    })
  }
  if (typeof app.isReady === 'function' && app.isReady()) {
    attachLifecycleGuard()
  } else if (typeof app.whenReady === 'function') {
    void app.whenReady().then(attachLifecycleGuard)
  }
  app.once('will-quit', () => {
    lifecycleGuardDisposed = true
    pendingAttachLifecycleGuard = undefined
    disposeLifecycleGuard?.()
    disposeLifecycleGuard = undefined
    disableMainProcessNetworkCapture()
    void network.close().catch(() => console.error('[managed-network] Proxy shutdown failed'))
  })
}

export function getManagedNetwork(): NetworkService {
  if (!desktopNetwork) {
    throw new Error('Managed network is unavailable on this host.')
  }
  return desktopNetwork
}

export function isManagedNetworkProtectionActive(): boolean {
  return desktopNetwork?.strictRoutingActive === true
}

/** Ensure loopback listeners are ready before Electron session proxy or main-process fetch initializes. */
export async function ensureManagedNetworkReadyForStartup(): Promise<void> {
  const network = desktopNetwork
  if (!network) {
    return
  }
  const needsImmediateStart =
    network.strictRoutingActive ||
    network.claudeProxyMode === 'proxy' ||
    network.claudeProxyMode === 'auto'
  if (needsImmediateStart) {
    await network.start()
  }
}

export function getManagedNetworkIfConfigured(): NetworkService | undefined {
  return desktopNetwork
}

export function captureProxyEndpoint(channel: CaptureChannelKey = 'app'): string | undefined {
  const network = desktopNetwork
  if (!network || !network.capture.policySupportedSync()) {
    return undefined
  }
  return network.channelProxyUrl(channel)
}

/** Resolve a capture endpoint for a new session, starting listeners lazily when the app did not. */
export async function ensureCaptureProxyEndpoint(
  channel: CaptureChannelKey = 'executor'
): Promise<string | undefined> {
  const existing = captureProxyEndpoint(channel)
  if (existing) {
    return existing
  }
  const network = await ensureCaptureProxyStarted()
  return network && network.capture.policySupportedSync()
    ? network.channelProxyUrl(channel)
    : undefined
}

export async function captureProxyEndpointForSession(
  source: 'app' | 'browser' | 'claude'
): Promise<string | undefined> {
  const network = desktopNetwork
  if (!network || !(await network.captureRoutingSupported())) {
    return undefined
  }
  return network.channelProxyUrl(source)
}

type GlobalProxyEnvironment = {
  setGlobalProxyFromEnv?: (env?: Record<string, string | undefined>) => (() => void) | void
}

let restoreMainProcessProxy: (() => void) | undefined

/** Route raw main-process fetch/http through the protected or capture proxy; loopback bypasses stay intact. */
export function enableMainProcessNetworkCapture(): void {
  if (restoreMainProcessProxy) {
    return
  }
  const strict = desktopNetwork?.strictRoutingActive === true
  const endpoint = strict ? desktopNetwork?.channelProxyUrl('app') : captureProxyEndpoint('app')
  if (!endpoint) {
    return
  }
  const setter = (nodeHttp as unknown as GlobalProxyEnvironment).setGlobalProxyFromEnv
  if (typeof setter !== 'function') {
    return
  }
  try {
    const restored = setter.call(
      nodeHttp,
      proxyEndpointEnvironment(endpoint, strict ? MANAGED_PROXY_LOOPBACK : CAPTURE_PROXY_NO_PROXY)
    )
    if (typeof restored === 'function') {
      restoreMainProcessProxy = restored
    }
  } catch (error) {
    console.warn('[managed-network] Main-process fetch capture is unavailable:', error)
  }
}

export function syncMainProcessNetworkCapture(): void {
  disableMainProcessNetworkCapture()
  enableMainProcessNetworkCapture()
}

export function disableMainProcessNetworkCapture(): void {
  restoreMainProcessProxy?.()
  restoreMainProcessProxy = undefined
}

export function protectedProxyEndpoint(
  source: Exclude<ManagedNetworkSource, 'claude'>
): string | undefined {
  if (!desktopNetwork?.strictRoutingActive) {
    return undefined
  }
  const endpoint = desktopNetwork.channelProxyUrl(source)
  if (!endpoint) {
    throw new Error('The managed network proxy is unavailable.')
  }
  return endpoint
}

export function assertClaudeStrictProxy(): void {
  desktopNetwork?.claudeStrictProxy.assertMet()
}

export function isClaudeProcessGuardEnabled(): boolean {
  return desktopNetwork ? desktopNetwork.claudeProcessGuard : true
}

export function managedClaudeProxy(): { endpoint: string; strict: boolean } | undefined {
  if (!desktopNetwork) {
    return undefined
  }
  // While its strict proxy is missing, Claude still gets the managed endpoint, which refuses it.
  const { claudeProxyMode, strictRoutingActive, claudeStrictProxy } = desktopNetwork
  if (claudeProxyMode === 'inherit' && !strictRoutingActive && !claudeStrictProxy.missing) {
    return undefined
  }
  const endpoint = desktopNetwork.channelProxyUrl('claude')
  if (!endpoint) {
    throw new Error('The managed network proxy is unavailable.')
  }
  return {
    endpoint,
    strict:
      desktopNetwork.strictRoutingActive ||
      desktopNetwork.claudeProxyMode === 'auto' ||
      desktopNetwork.claudeProxyMode === 'proxy'
  }
}
