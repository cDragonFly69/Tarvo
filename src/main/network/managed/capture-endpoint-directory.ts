import { CaptureProxyAuthRegistry } from './capture-proxy-auth'
import type { CaptureChannelKey } from './capture-channels'
import type { ManagedListenerKey, ManagedNetworkSource } from './network-listeners'
import { localListenerHost } from './network-policy'

export type CaptureDeviceCredentials = {
  host: string
  port: number
  username: string
  password: string
}

export class CaptureEndpointDirectory {
  readonly auth = new CaptureProxyAuthRegistry()
  readonly endpoints = new Map<ManagedListenerKey, string>()

  endpoint(source: ManagedNetworkSource): string {
    const endpoint = this.endpoints.get(source)
    if (!endpoint) {
      throw new Error('The managed network proxy is unavailable.')
    }
    return endpoint
  }

  channelEndpoint(key: CaptureChannelKey): string | undefined {
    return this.endpoints.get(key)
  }

  channelProxyUrl(key: CaptureChannelKey): string | undefined {
    const endpoint = this.endpoints.get(key)
    return endpoint ? this.auth.proxyUrl(key, endpoint) : undefined
  }

  channelCredential(key: CaptureChannelKey): CaptureDeviceCredentials | undefined {
    const endpoint = this.endpoints.get(key)
    const credential = this.auth.credential(key)
    if (!endpoint || !credential) {
      return undefined
    }
    const url = new URL(endpoint)
    return {
      host: url.hostname,
      port: Number(url.port),
      username: credential.username,
      password: credential.password
    }
  }

  ownsEndpoint(value: string): boolean {
    try {
      const url = new URL(value)
      return (
        localListenerHost(url.hostname) &&
        [...this.endpoints.values()].some((endpoint) => new URL(endpoint).port === url.port)
      )
    } catch {
      return false
    }
  }

  clear(): void {
    this.endpoints.clear()
    this.auth.clear()
  }
}
