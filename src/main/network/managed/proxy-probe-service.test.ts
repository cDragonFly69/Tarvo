import { once } from 'node:events'
import { createServer } from 'node:net'
import { expect, it } from 'vitest'
import { probeConfiguredProxy } from './proxy-probe-service'
import { sanitizeNetworkSettings } from '../../ipc/settings/network-settings-sanitization'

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
