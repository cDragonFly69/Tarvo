import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { CaptureChannelKey } from './capture-channels'

export type CaptureProxyCredential = {
  username: string
  password: string
  authorization: string
}

function createCredential(channelKey: CaptureChannelKey): CaptureProxyCredential {
  const username = `tavro-${channelKey}`
  const password = randomBytes(32).toString('base64url')
  return {
    username,
    password,
    authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`
  }
}

export function isProxyAuthorizationValid(
  credential: CaptureProxyCredential,
  header: string | readonly string[] | undefined
): boolean {
  if (typeof header !== 'string') {
    return false
  }
  const match = /^Basic\s+(\S+)\s*$/i.exec(header)
  if (!match?.[1]) {
    return false
  }
  const actual = Buffer.from(match[1])
  const expected = Buffer.from(credential.authorization.slice('Basic '.length))
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function credentialedProxyUrl(endpoint: string, credential: CaptureProxyCredential): string {
  const url = new URL(endpoint)
  return `${url.protocol}//${encodeURIComponent(credential.username)}:${encodeURIComponent(credential.password)}@${url.host}`
}

/** Random per-run, per-channel loopback proxy credentials; secrets never enter the connection store. */
export class CaptureProxyAuthRegistry {
  private readonly credentials = new Map<CaptureChannelKey, CaptureProxyCredential>()

  reset(keys: Iterable<CaptureChannelKey>): void {
    this.credentials.clear()
    for (const key of keys) {
      this.credentials.set(key, createCredential(key))
    }
  }

  credential(key: CaptureChannelKey): CaptureProxyCredential | undefined {
    return this.credentials.get(key)
  }

  proxyUrl(key: CaptureChannelKey, endpoint: string): string | undefined {
    const credential = this.credentials.get(key)
    return credential ? credentialedProxyUrl(endpoint, credential) : undefined
  }

  isAuthorized(key: CaptureChannelKey, header: string | readonly string[] | undefined): boolean {
    const credential = this.credentials.get(key)
    return credential ? isProxyAuthorizationValid(credential, header) : false
  }

  clear(): void {
    this.credentials.clear()
  }
}
