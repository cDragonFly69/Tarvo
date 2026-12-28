import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'
import { getMainHttpClient, type MainHttpClient } from '../network/http-client'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { CcSwitchReplayStore } from './cc-switch-replay-store'
import { nativeBridgeProtocol } from './cc-switch-protocol-headers'
import { ModelProtocolError } from './protocol/model-protocol-types'
import {
  createConversionDeniedTurns,
  handleConversionRequest,
  writeConversionError,
  type ConversionRoute
} from './cc-switch-protocol-conversion'
import { RustCcSwitchBridgeProcess } from './cc-switch-bridge-rust'
import {
  invalidateBridgeNetworkCache,
  refreshBridgeNetworkCache,
  resolveBridgeNetworkDecision
} from './cc-switch-bridge-network'
import { onProxySessionReadinessChanged } from '../network/proxy-session-readiness-listeners'

const MAX_BRIDGE_ROUTES = 512
const MODEL_REQUEST_TIMEOUT_MS = 10 * 60_000

function constantTimeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Native data-plane forwarding runs in `tavro-rust`; this host owns routes and protocol conversion. */
export class CcSwitchProtocolBridge {
  private readonly routes = new Map<string, ConversionRoute>()
  private readonly deniedTurns = createConversionDeniedTurns()
  private readonly rust: RustCcSwitchBridgeProcess
  private readonly server = createServer((request, response) => {
    void this.handleInternal(request, response)
  })
  private origin: string | undefined
  private internalOrigin: string | undefined
  private internalSecret: string | undefined
  private unsubscribeProxyPolicy: (() => void) | undefined

  constructor(
    private readonly http: () => MainHttpClient = getMainHttpClient,
    private readonly replay = new CcSwitchReplayStore(),
    options: { executable?: string } = {}
  ) {
    this.rust = new RustCcSwitchBridgeProcess(options)
  }

  async start(): Promise<void> {
    await refreshBridgeNetworkCache()
    await this.startConversionServer()
    try {
      this.origin = await this.rust.start()
    } catch (error) {
      await this.stopConversionServer()
      throw error
    }
    this.unsubscribeProxyPolicy = onProxySessionReadinessChanged(() => {
      invalidateBridgeNetworkCache()
      void refreshBridgeNetworkCache().then(() => this.refreshRouteNetworkDecisions())
    })
  }

  private refreshRouteNetworkDecisions(): void {
    if (!this.origin || this.rust.failure) {
      return
    }
    for (const [id, route] of this.routes) {
      try {
        this.registerRustRoute(id, route)
      } catch {
        // Bridge closed while a proxy policy update was pending.
      }
    }
  }

  private async startConversionServer(): Promise<void> {
    this.server.maxConnections = 64
    this.server.requestTimeout = MODEL_REQUEST_TIMEOUT_MS
    this.server.headersTimeout = 15_000
    this.server.on('clientError', (_error, socket) => socket.destroy())
    this.server.listen(0, '127.0.0.1')
    await once(this.server, 'listening')
    const address = this.server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Model protocol bridge did not obtain a local address.')
    }
    this.internalOrigin = `http://127.0.0.1:${address.port}`
    this.internalSecret = randomBytes(32).toString('hex')
    this.server.unref()
  }

  private async stopConversionServer(): Promise<void> {
    this.server.closeAllConnections()
    if (this.server.listening) {
      await new Promise<void>((resolve, reject) =>
        this.server.close((error) => (error ? reject(error) : resolve()))
      )
    }
  }

  register(provider: ResolvedCcSwitchProvider): { baseURL: string; key: string } {
    if (!this.origin) {
      throw new Error('Model protocol bridge is not running.')
    }
    if (this.rust.failure) {
      throw this.rust.failure
    }
    const id = createHash('sha256')
      .update(JSON.stringify([provider.app, provider.endpointIdentity, provider.key]))
      .digest('hex')
    let route = this.routes.get(id)
    if (!route) {
      if (this.routes.size >= MAX_BRIDGE_ROUTES) {
        throw new Error('Too many active model API routes; restart Tavro before adding another.')
      }
      route = {
        provider,
        token: randomBytes(32).toString('hex'),
        protocol: nativeBridgeProtocol(provider)
      }
      this.routes.set(id, route)
      try {
        this.registerRustRoute(id, route)
      } catch (error) {
        this.routes.delete(id)
        throw error
      }
    }
    return {
      baseURL: `${this.origin}/bridge/${id}${provider.app === 'codex' ? '/v1' : ''}`,
      key: route.token
    }
  }

  private registerRustRoute(id: string, route: ConversionRoute): void {
    if (!this.internalOrigin || !this.internalSecret) {
      throw new Error('Model conversion server is not running.')
    }
    const native =
      route.protocol === 'gemini'
        ? route.provider.protocol === 'gemini'
        : route.protocol === route.provider.protocol
    // DSH Anthropic routes delegate to Node so the bridge replaces `deepseek-harness` User-Agent and applies customHeaders.
    const forceDelegate = route.provider.app === 'dsh' && route.provider.protocol === 'anthropic'
    const network =
      native && !forceDelegate
        ? resolveBridgeNetworkDecision(route.provider, this.http())
        : ({ mode: 'delegate' } as const)
    this.rust.registerRoute({
      id,
      token: route.token,
      mode: network.mode,
      app: route.provider.app,
      protocol: route.provider.protocol,
      routeProtocol: route.protocol,
      baseURL: route.provider.baseURL,
      key: route.provider.key,
      bearer: route.provider.bearer,
      customHeaders: route.provider.customHeaders ?? {},
      delegateBaseURL: this.internalOrigin,
      delegateSecret: this.internalSecret,
      proxyURL: network.mode === 'native' ? network.proxyURL : undefined,
      proxyBypass: network.mode === 'native' ? network.proxyBypass : undefined
    })
  }

  async close(): Promise<void> {
    this.unsubscribeProxyPolicy?.()
    this.unsubscribeProxyPolicy = undefined
    this.routes.clear()
    this.deniedTurns.clear()
    await this.rust.close()
    await this.stopConversionServer()
    this.origin = undefined
    this.internalOrigin = undefined
    this.internalSecret = undefined
  }

  private isInternalRequest(request: IncomingMessage): boolean {
    if (!this.internalSecret || !this.internalOrigin) {
      return false
    }
    const secret = request.headers['x-tavro-bridge-internal']
    if (typeof secret !== 'string' || !constantTimeEqual(secret, this.internalSecret)) {
      return false
    }
    return request.headers.host === new URL(this.internalOrigin).host && !request.headers.origin
  }

  private async handleInternal(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const abort = new AbortController()
    response.once('close', () => {
      if (!response.writableFinished) {
        abort.abort()
      }
    })
    request.once('aborted', () => abort.abort())
    request.on('error', () => abort.abort())
    response.on('error', () => abort.abort())
    let route: ConversionRoute | undefined
    try {
      if (!this.isInternalRequest(request)) {
        throw new ModelProtocolError('Model route authentication failed.', 401)
      }
      const rawUrl = request.url ?? ''
      const queryIndex = rawUrl.indexOf('?')
      const pathname = queryIndex !== -1 ? rawUrl.slice(0, queryIndex) : rawUrl
      const search = queryIndex !== -1 ? rawUrl.slice(queryIndex) : ''
      const bridgeMatch = /^\/bridge\/([a-f0-9]{64})(\/.*)$/.exec(pathname)
      route = bridgeMatch ? this.routes.get(bridgeMatch[1]!) : undefined
      if (!route || !bridgeMatch) {
        throw new ModelProtocolError('Model route authentication failed.', 401)
      }
      await handleConversionRequest({
        request,
        response,
        route,
        routePath: bridgeMatch[2]!,
        pathname,
        search,
        context: { http: this.http, replay: this.replay, deniedTurns: this.deniedTurns },
        abort: abort.signal
      })
    } catch (error) {
      writeConversionError(response, route, error)
    }
  }
}

let bridge: Promise<CcSwitchProtocolBridge> | undefined

export async function ccSwitchProtocolEndpoint(
  provider: ResolvedCcSwitchProvider
): Promise<{ baseURL: string; key: string }> {
  bridge ??= (async () => {
    const environment = getAppEnvironment()
    const current = new CcSwitchProtocolBridge()
    await current.start()
    environment.onWillQuit(() => {
      void current
        .close()
        .catch((error) => console.error('[cc-switch] Model bridge shutdown failed', error))
    })
    return current
  })().catch((error) => {
    bridge = undefined
    throw error
  })
  const ready = await bridge
  await refreshBridgeNetworkCache()
  return ready.register(provider)
}
