import { once } from 'node:events'
import { createServer } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { probeConfiguredProxy } from './proxy-probe-service'
import { sanitizeNetworkSettings } from '../../ipc/settings/network-settings-sanitization'
import { setNetworkProxySettingsSource } from '../../browser/network/execution-routes/browser-network-proxy-settings-source'
import {
  PROXY_URL_FAILURE_COPY,
  serializeStructuredProxyConfig
} from '../../../shared/network/network-proxy'

afterEach(() => {
  setNetworkProxySettingsSource(null)
})

it('validates before overwriting a saved endpoint and redacts both open and refused probes', async () => {
  const settings = { httpProxyUrl: 'http://localhost:8080' }
  expect(() => sanitizeNetworkSettings({ httpProxyUrl: 'localhost:0' }, settings)).toThrow()
  expect(settings.httpProxyUrl).toBe('http://localhost:8080')
  const server = createServer((socket) => socket.end())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  if (!addr || typeof addr === 'string') {
    throw new Error('Missing loopback port')
  }
  const endpoint = `127.0.0.1:${addr.port}`
  const input = { candidateUrl: `http://user:fixture@${endpoint}` }
  const redacted = `http://***:***@${endpoint}`
  try {
    sanitizeNetworkSettings({ httpProxyUrl: endpoint }, settings)
    expect(settings.httpProxyUrl).toBe(`http://${endpoint}`)
    expect(await probeConfiguredProxy(input)).toMatchObject({
      source: 'manual',
      reachable: true,
      endpoint: redacted
    })
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  expect(await probeConfiguredProxy(input)).toMatchObject({
    reachable: false,
    endpoint: redacted,
    error: 'ECONNREFUSED'
  })
})

describe('probeConfiguredProxy structured proxy snapshot', () => {
  it('probes the structured default server instead of the legacy URL field', async () => {
    const server = createServer((socket) => socket.end())
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    if (!addr || typeof addr === 'string') {
      throw new Error('Missing loopback port')
    }
    setNetworkProxySettingsSource(() => ({
      httpProxyUrl: 'http://127.0.0.1:1',
      httpProxyConfig: serializeStructuredProxyConfig({
        version: 1,
        defaultServer: {
          protocol: 'socks5',
          host: '127.0.0.1',
          port: addr.port,
          username: 'alice',
          password: 'secret'
        },
        overrides: {},
        proxyDnsViaSocks: true
      })
    }))
    try {
      const result = await probeConfiguredProxy()
      expect(result).toMatchObject({
        source: 'manual',
        endpoint: `socks5h://***:***@127.0.0.1:${addr.port}`,
        reachable: true
      })
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('reports invalid structured configs as manual probe errors', async () => {
    setNetworkProxySettingsSource(() => ({
      httpProxyUrl: 'http://127.0.0.1:8080',
      httpProxyConfig: '{"version":1}',
      httpProxyBypassRules: ''
    }))
    await expect(probeConfiguredProxy()).resolves.toMatchObject({
      source: 'manual',
      endpoint: null,
      reachable: false,
      error: PROXY_URL_FAILURE_COPY.invalid
    })
  })
})
