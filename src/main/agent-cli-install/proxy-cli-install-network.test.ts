import { createServer, request as httpRequest, type Server } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProxyCliInstallNetwork } from './proxy-cli-install-network'
import { serializeStructuredProxyConfig } from '../../shared/network/network-proxy'

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Server did not bind to a TCP port.')
  }
  return address.port
}

let servers: Server[] = []
afterEach(async () => {
  for (const server of servers) {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  servers = []
})

describe('createProxyCliInstallNetwork', () => {
  it('routes downloads through the configured HTTP proxy and redacts credentials in the label', async () => {
    const origin = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('#!/bin/sh\necho origin\n')
    })
    const originPort = await listen(origin)
    const proxiedUrls: string[] = []
    const proxy = createServer((request, response) => {
      proxiedUrls.push(request.url ?? '')
      const target = new URL(request.url ?? '')
      const upstream = httpRequest(
        target,
        { method: request.method, headers: request.headers, agent: false },
        (upstreamResponse) => {
          response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers)
          upstreamResponse.pipe(response)
        }
      )
      upstream.on('error', () => {
        response.writeHead(502)
        response.end()
      })
      request.pipe(upstream)
    })
    const proxyPort = await listen(proxy)
    servers = [origin, proxy]
    const originUrl = `http://127.0.0.1:${originPort}/install.sh`
    const result = createProxyCliInstallNetwork(
      { httpProxyUrl: `http://alice:secret@127.0.0.1:${proxyPort}` },
      { env: {}, platform: 'linux' }
    )
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.network.viaProxy).toBe(true)
    expect(result.network.proxyLabel).toBe(`http://***:***@127.0.0.1:${proxyPort}`)
    const response = await result.network.fetch(originUrl)
    expect(await response.text()).toBe('#!/bin/sh\necho origin\n')
    expect(proxiedUrls).toEqual([originUrl])
  })

  it('uses the default fetcher when no manual proxy is configured and rejects invalid protocols', () => {
    const defaultFetch = vi.fn(async () => new Response('direct', { status: 200 }))
    const direct = createProxyCliInstallNetwork(
      { httpProxyUrl: '' },
      { env: {}, platform: 'linux', defaultFetch }
    )
    expect(direct.ok).toBe(true)
    if (direct.ok) {
      expect(direct.network.viaProxy).toBe(false)
      expect(direct.network.proxyLabel).toBeNull()
      void direct.network.fetch('https://claude.ai/install.sh')
      expect(defaultFetch).toHaveBeenCalledWith('https://claude.ai/install.sh', undefined)
    }
    expect(
      createProxyCliInstallNetwork(
        { httpProxyUrl: 'socks4://alice:secret@proxy:1080' },
        { env: {} }
      )
    ).toMatchObject({ ok: false, code: 'unsupportedProtocol' })
  })

  it('rejects structured configs with unsupported protocol overrides before fetching', () => {
    const defaultFetch = vi.fn(async () => new Response('direct', { status: 200 }))
    const settings = {
      httpProxyConfig: serializeStructuredProxyConfig({
        version: 1,
        defaultServer: {
          protocol: 'http',
          host: '127.0.0.1',
          port: 7897,
          username: 'alice',
          password: 'secret'
        },
        overrides: {
          https: { protocol: 'socks4', host: 'proxy.corp.local', port: 1080 }
        },
        proxyDnsViaSocks: false
      }),
      httpProxyUrl: 'http://127.0.0.1:7897'
    }
    const result = createProxyCliInstallNetwork(settings, { env: {}, defaultFetch })
    expect(result).toMatchObject({ ok: false, code: 'unsupportedProtocol' })
    expect(JSON.stringify(result)).not.toContain('secret')
    expect(defaultFetch).not.toHaveBeenCalled()
  })
})
