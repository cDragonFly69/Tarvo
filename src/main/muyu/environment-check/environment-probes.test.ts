import { expect, it, vi } from 'vitest'
import { conflictingVariables } from './shell-proxy-conflicts'
import { preferFirstResult } from './http'
import { resolveDnsLeak } from './dns-leak'
import { probeFetch } from './probe-session'

vi.mock('./probe-session', () => ({ probeFetch: vi.fn() }))
vi.mock('../../network/http-client', () => ({}))

it('identifies overrides without returning shell values or expanding variables', () => {
  expect(
    conflictingVariables(
      [
        '# export HTTP_PROXY=http://ignored',
        'https_proxy=http://alice:secret@localhost:8000',
        'HTTPS_PROXY=socks5://localhost',
        'export NO_PROXY="localhost,.anthropic.com"',
        'TZ=Asia/Shanghai',
        'ALL_PROXY=$HTTPS_PROXY'
      ].join('\n')
    )
  ).toEqual(['HTTPS_PROXY', 'NO_PROXY', 'TZ'])
})
it('accepts DNS resolver arrays and discards non-DNS records', async () => {
  vi.mocked(probeFetch).mockImplementation(async (url) => {
    if (url.endsWith('/id')) {
      return new Response('12345')
    }
    if (url.endsWith('?json')) {
      return Response.json([
        { type: 'ip', ip: '192.0.2.1' },
        { type: 'dns', ip: '192.0.2.2', country: 'JP' }
      ])
    }
    return new Response(null, { status: 503 })
  })
  const result = await resolveDnsLeak({
    route: { kind: 'local-proxy', takeover: true },
    dohTrace: null
  })
  expect(result?.resolvers.map((r) => r.ip)).toEqual(['192.0.2.2'])
})
it('aborts an unresponsive preferred provider and preserves the completed result', async () => {
  let aborted = false
  const value = await preferFirstResult<string>(
    [
      (signal) =>
        new Promise(() => {
          signal.addEventListener('abort', () => {
            aborted = true
          })
        }),
      async () => 'US'
    ],
    { timeoutMs: 20, preferWaitMs: 500 }
  )
  expect(value).toBe('US')
  expect(aborted).toBe(true)
})
