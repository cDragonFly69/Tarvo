// Per-request proxy-capable fetch for Node update traffic; never changes Node's global dispatcher.

import * as nodeHttp from 'node:http'
import * as nodeHttps from 'node:https'
import { hostBypassesNoProxy, noProxyRules, proxyUrlForTarget } from './node-proxy-bypass-rules'
import { abortReason, bodyPayload, connectTlsOverSocket, sendRequest } from './node-proxy-request'
import { openSocks5Tunnel, parseSocks5ProxyUrl } from './node-socks5-proxy'

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 5

async function requestOnce(
  url: URL,
  method: string,
  headers: Headers,
  payload: string | Buffer | null,
  signal: AbortSignal | null | undefined,
  proxyEnv: nodeHttp.ProxyEnv
): Promise<Response> {
  if (signal?.aborted) {
    throw abortReason(signal)
  }
  const https = url.protocol === 'https:'
  const selectedProxy = proxyUrlForTarget(proxyEnv, https ? 'https:' : 'http:')
  const socksProxy = selectedProxy ? parseSocks5ProxyUrl(selectedProxy) : null
  if (socksProxy) {
    const port = Number(url.port || (https ? 443 : 80))
    const targetHost = url.hostname.replace(/^\[|\]$/g, '')
    if (hostBypassesNoProxy(targetHost, port, noProxyRules(proxyEnv))) {
      const agent = https
        ? new nodeHttps.Agent({ keepAlive: false })
        : new nodeHttp.Agent({ keepAlive: false })
      return sendRequest(url, method, headers, payload, signal, agent)
    }
    const rawSocket = await openSocks5Tunnel(socksProxy, targetHost, port, signal ?? undefined)
    try {
      const socket = https
        ? await connectTlsOverSocket(rawSocket, targetHost, signal ?? undefined)
        : rawSocket
      const agent = https
        ? new nodeHttps.Agent({ keepAlive: false })
        : new nodeHttp.Agent({ keepAlive: false })
      agent.createConnection = () => socket
      return await sendRequest(url, method, headers, payload, signal, agent, () => {
        if (!socket.destroyed) {
          socket.destroy()
        }
        if (!rawSocket.destroyed) {
          rawSocket.destroy()
        }
      })
    } catch (error) {
      rawSocket.destroy()
      throw error
    }
  }
  const agent = https
    ? new nodeHttps.Agent({ proxyEnv, keepAlive: false })
    : new nodeHttp.Agent({ proxyEnv, keepAlive: false })
  return sendRequest(url, method, headers, payload, signal, agent)
}

/** Fetch through the given proxy env using per-request Node agents (HTTP/HTTPS proxy or SOCKS5). */
export async function nodeProxyFetch(
  url: string,
  init: RequestInit | undefined,
  proxyEnv: nodeHttp.ProxyEnv
): Promise<Response> {
  const signal = init?.signal ?? undefined
  if (signal?.aborted) {
    throw abortReason(signal)
  }
  let currentUrl = new URL(url)
  let method = (init?.method ?? 'GET').toUpperCase()
  const headers = new Headers(init?.headers)
  let payload = bodyPayload(init?.body)
  for (let redirects = 0; ; redirects += 1) {
    if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') {
      throw new TypeError(`Unsupported URL protocol: ${currentUrl.protocol}`)
    }
    const response = await requestOnce(currentUrl, method, headers, payload, signal, proxyEnv)
    const location = response.headers.get('location')
    const redirectable =
      REDIRECT_STATUSES.has(response.status) && location && init?.redirect !== 'manual'
    if (!redirectable || redirects >= MAX_REDIRECTS) {
      return response
    }
    await response.body?.cancel().catch(() => undefined)
    currentUrl = new URL(location, currentUrl)
    if (
      response.status === 303 ||
      ((response.status === 301 || response.status === 302) && method === 'POST')
    ) {
      method = 'GET'
      payload = null
      headers.delete('content-length')
      headers.delete('content-type')
    }
  }
}
