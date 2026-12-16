// Minimal SOCKS5 CONNECT client for Node-side update traffic; Node's proxyEnv support ignores SOCKS URLs.

import { connect, isIP, type Socket } from 'node:net'

const SOCKS_VERSION = 5
const AUTH_VERSION = 1
const METHOD_NO_AUTH = 0x00
const METHOD_USER_PASS = 0x02
const METHOD_NONE = 0xff
const COMMAND_CONNECT = 0x01

export type Socks5ProxyConfig = {
  host: string
  port: number
  username: string
  password: string
}

const SOCKS_PROTOCOLS = new Set(['socks:', 'socks5:', 'socks5h:'])

export function parseSocks5ProxyUrl(value: string): Socks5ProxyConfig | null {
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return null
  }
  if (!SOCKS_PROTOCOLS.has(parsed.protocol)) {
    return null
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '')
  if (!host) {
    return null
  }
  const port = Number(parsed.port || 1080)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null
  }
  return {
    host,
    port,
    username: decodeURIComponent(parsed.username || ''),
    password: decodeURIComponent(parsed.password || '')
  }
}

function ipv4Bytes(host: string): Buffer {
  return Buffer.from(host.split('.').map((part) => Number(part) & 0xff))
}

function ipv6Bytes(host: string): Buffer {
  const literal = host.replace(/^\[|\]$/g, '')
  const [head = '', tail] = literal.split('::')
  const headParts = head ? head.split(':') : []
  const tailParts = tail ? tail.split(':') : []
  const missing = 8 - headParts.length - tailParts.length
  const groups = [
    ...headParts,
    ...Array.from({ length: Math.max(0, missing) }, () => '0'),
    ...tailParts
  ]
  const bytes = Buffer.alloc(16)
  groups.slice(0, 8).forEach((group, index) => {
    bytes.writeUInt16BE(Number.parseInt(group || '0', 16) & 0xffff, index * 2)
  })
  return bytes
}

function encodeTarget(host: string, port: number): Buffer {
  const family = isIP(host)
  let address: Buffer
  if (family === 4) {
    address = Buffer.concat([Buffer.from([0x01]), ipv4Bytes(host)])
  } else if (family === 6) {
    address = Buffer.concat([Buffer.from([0x04]), ipv6Bytes(host)])
  } else {
    const name = Buffer.from(host, 'utf8')
    if (name.length === 0 || name.length > 255) {
      throw new Error('SOCKS5 target hostname is invalid.')
    }
    address = Buffer.concat([Buffer.from([0x03, name.length]), name])
  }
  const portBytes = Buffer.alloc(2)
  portBytes.writeUInt16BE(port, 0)
  return Buffer.concat([address, portBytes])
}

function authPacket(proxy: Socks5ProxyConfig): Buffer {
  const username = Buffer.from(proxy.username, 'utf8')
  const password = Buffer.from(proxy.password, 'utf8')
  if (username.length > 255 || password.length > 255) {
    throw new Error('SOCKS5 proxy credentials are too long.')
  }
  return Buffer.concat([
    Buffer.from([AUTH_VERSION, username.length]),
    username,
    Buffer.from([password.length]),
    password
  ])
}

function connectPacket(host: string, port: number): Buffer {
  return Buffer.concat([
    Buffer.from([SOCKS_VERSION, COMMAND_CONNECT, 0x00]),
    encodeTarget(host, port)
  ])
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError')
}

function socksReplyError(code: number): Error {
  const labels: Record<number, string> = {
    1: 'general failure',
    2: 'connection not allowed',
    3: 'network unreachable',
    4: 'host unreachable',
    5: 'connection refused',
    6: 'TTL expired',
    7: 'command not supported',
    8: 'address type not supported'
  }
  return new Error(`SOCKS5 proxy rejected the connection (${labels[code] ?? `code ${code}`}).`)
}

/** Opens a CONNECT tunnel through a SOCKS5 proxy and resolves with the connected socket. */
export function openSocks5Tunnel(
  proxy: Socks5ProxyConfig,
  targetHost: string,
  targetPort: number,
  signal?: AbortSignal
): Promise<Socket> {
  if (signal?.aborted) {
    return Promise.reject(abortReason(signal))
  }
  return new Promise((resolve, reject) => {
    const socket = connect({ host: proxy.host, port: proxy.port })
    let buffer: Buffer = Buffer.alloc(0)
    let stage: 'greeting' | 'auth' | 'connect' = 'greeting'
    let settled = false
    const cleanup = (): void => {
      socket.off('data', onData)
      socket.off('error', onError)
      socket.off('close', onClose)
      socket.off('connect', onConnect)
      signal?.removeEventListener('abort', onAbort)
    }
    const fail = (error: unknown): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      socket.destroy()
      reject(error)
    }
    const finish = (extra: Buffer): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      if (extra.length > 0) {
        socket.unshift(extra)
      }
      resolve(socket)
    }
    const sendConnect = (): void => {
      try {
        socket.write(connectPacket(targetHost, targetPort))
      } catch (error) {
        fail(error)
      }
    }
    const pump = (): void => {
      while (!settled) {
        if (stage === 'greeting') {
          if (buffer.length < 2) {
            return
          }
          const version = buffer[0]
          const method = buffer[1]
          buffer = buffer.subarray(2)
          if (version !== SOCKS_VERSION) {
            fail(new Error('SOCKS5 proxy sent an invalid greeting.'))
            return
          }
          if (method === METHOD_NO_AUTH) {
            stage = 'connect'
            sendConnect()
            continue
          }
          if (method === METHOD_USER_PASS) {
            if (!proxy.username && !proxy.password) {
              fail(new Error('SOCKS5 proxy requires authentication.'))
              return
            }
            try {
              socket.write(authPacket(proxy))
            } catch (error) {
              fail(error)
              return
            }
            stage = 'auth'
            continue
          }
          fail(
            method === METHOD_NONE
              ? new Error('SOCKS5 proxy offered no supported authentication method.')
              : new Error('SOCKS5 proxy requested an unsupported authentication method.')
          )
          return
        }
        if (stage === 'auth') {
          if (buffer.length < 2) {
            return
          }
          const version = buffer[0]
          const status = buffer[1]
          buffer = buffer.subarray(2)
          if (version !== AUTH_VERSION || status !== 0x00) {
            fail(new Error('SOCKS5 proxy authentication failed.'))
            return
          }
          stage = 'connect'
          sendConnect()
          continue
        }
        if (buffer.length < 4) {
          return
        }
        if (buffer[0] !== SOCKS_VERSION) {
          fail(new Error('SOCKS5 proxy sent an invalid reply.'))
          return
        }
        const reply = buffer[1]
        const addressType = buffer[3]
        let replyLength: number
        if (addressType === 0x01) {
          replyLength = 10
        } else if (addressType === 0x04) {
          replyLength = 22
        } else if (addressType === 0x03) {
          if (buffer.length < 5) {
            return
          }
          replyLength = 4 + 1 + buffer[4] + 2
        } else {
          fail(new Error('SOCKS5 proxy sent an unknown address type.'))
          return
        }
        if (buffer.length < replyLength) {
          return
        }
        const extra = buffer.subarray(replyLength)
        buffer = Buffer.alloc(0)
        if (reply !== 0x00) {
          fail(socksReplyError(reply))
          return
        }
        finish(extra)
        return
      }
    }
    const onData = (chunk: Buffer): void => {
      buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk])
      pump()
    }
    const onError = (error: Error): void => fail(error)
    const onClose = (): void => fail(new Error('SOCKS5 proxy closed the connection.'))
    const onAbort = (): void => fail(abortReason(signal!))
    const onConnect = (): void => {
      socket.off('connect', onConnect)
      try {
        const methods =
          proxy.username || proxy.password ? [METHOD_NO_AUTH, METHOD_USER_PASS] : [METHOD_NO_AUTH]
        socket.write(Buffer.from([SOCKS_VERSION, methods.length, ...methods]))
      } catch (error) {
        fail(error)
        return
      }
      pump()
    }
    socket.on('connect', onConnect)
    socket.on('data', onData)
    socket.on('error', onError)
    socket.on('close', onClose)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
