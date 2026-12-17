/**
 * 本机代理探测：Muyu 的 route kind 里有 `local-proxy`（面板显示「本机代理 http://127.0.0.1:7890」）。
 * 做法与本机监听端口一致——扫常见代理端口，再用 CONNECT 握手确认它确实是个 HTTP 代理。
 */
import { connect } from 'node:net'

/** 常见代理软件的默认 HTTP 代理端口（Clash / V2Ray / Surge / Mihomo / sing-box 等）。 */
const CANDIDATE_PORTS = [
  7890, 7891, 7892, 7893, 7897, 7898, 7899, 1080, 1081, 1087, 1088, 2080, 8118, 8888, 8889, 9090,
  6152, 6153, 10808, 10809, 20171, 33210, 7777
]
const HANDSHAKE_TIMEOUT_MS = 1_500
const HANDSHAKE_TARGET = 'claude.ai:443'

export function completesHandshake(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port })
    let buffer = ''
    const finish = (ok: boolean): void => {
      clearTimeout(timer)
      socket.destroy()
      resolve(ok)
    }
    const timer = setTimeout(() => finish(false), HANDSHAKE_TIMEOUT_MS)
    socket.once('connect', () => {
      socket.write(
        `CONNECT ${HANDSHAKE_TARGET} HTTP/1.1\r\nHost: ${HANDSHAKE_TARGET}\r\nProxy-Connection: keep-alive\r\n\r\n`
      )
    })
    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('latin1')
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(buffer)
      if (status) {
        finish(status[1] === '200')
      }
    })
    socket.once('error', () => finish(false))
  })
}

const PORT_BATCH_SIZE = 4
export async function detectLocalHttpProxy(): Promise<string | null> {
  for (let start = 0; start < CANDIDATE_PORTS.length; start += PORT_BATCH_SIZE) {
    const ports = CANDIDATE_PORTS.slice(start, start + PORT_BATCH_SIZE)
    const results = await Promise.all(ports.map((port) => completesHandshake(port)))
    const port = ports.find((_, index) => results[index])
    if (port) {
      return `http://127.0.0.1:${port}`
    }
  }
  return null
}

export function isLoopbackProxyUrl(proxyUrl: string): boolean {
  try {
    const { hostname } = new URL(proxyUrl)
    return (
      hostname === 'localhost' ||
      hostname === '::1' ||
      hostname === '[::1]' ||
      hostname.startsWith('127.')
    )
  } catch {
    return false
  }
}
