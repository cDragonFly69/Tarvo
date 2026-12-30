import { describe, expect, it } from 'vitest'
import {
  COMMON_LOCAL_PROXY_PORTS,
  detectLocalProxyCandidates,
  parseEnvProxyCandidates,
  parseScutilProxyOutput
} from '../shield-auto-detect'

describe('shield-auto-detect', () => {
  it('parses enabled SOCKS/HTTP/HTTPS entries from macOS scutil --proxy output', () => {
    const sample = `<dictionary> {
      HTTPEnable : 1
      HTTPPort : 7890
      HTTPProxy : 127.0.0.1
      HTTPSEnable : 1
      HTTPSPort : 7890
      HTTPSProxy : 127.0.0.1
      SOCKSEnable : 1
      SOCKSPort : 7891
      SOCKSProxy : 127.0.0.1
      ExceptionsList : <array> {
        0 : 127.0.0.1
      }
    }`
    expect(parseScutilProxyOutput(sample)).toEqual([
      { protocol: 'socks5', host: '127.0.0.1', port: 7891, source: 'scutil' },
      { protocol: 'http', host: '127.0.0.1', port: 7890, source: 'scutil' },
      { protocol: 'http', host: '127.0.0.1', port: 7890, source: 'scutil' }
    ])
  })

  it('ignores disabled scutil entries and invalid ports', () => {
    const sample = `<dictionary> {
      HTTPEnable : 0
      HTTPPort : 7890
      HTTPProxy : 127.0.0.1
      SOCKSEnable : 1
      SOCKSPort : 99999
      SOCKSProxy : 127.0.0.1
    }`
    expect(parseScutilProxyOutput(sample)).toEqual([])
  })

  it('parses ALL_PROXY, HTTPS_PROXY and HTTP_PROXY env vars', () => {
    const parsed = parseEnvProxyCandidates({
      ALL_PROXY: 'socks5h://127.0.0.1:7897',
      HTTPS_PROXY: 'https://127.0.0.1:8443',
      HTTP_PROXY: 'http://localhost:6152',
      IGNORE_ME: 'not-a-proxy'
    })
    expect(parsed).toEqual([
      { protocol: 'socks5', host: '127.0.0.1', port: 7897, source: 'env' },
      { protocol: 'https', host: '127.0.0.1', port: 8443, source: 'env' },
      { protocol: 'http', host: 'localhost', port: 6152, source: 'env' }
    ])
  })

  it('deduplicates candidates and prioritizes scutil > env > port-scan and socks5 > http', async () => {
    const candidates = await detectLocalProxyCandidates({
      platform: 'darwin',
      readScutilProxy: async () => `
        HTTPEnable : 1
        HTTPPort : 7890
        HTTPProxy : 127.0.0.1
        SOCKSEnable : 1
        SOCKSPort : 7890
        SOCKSProxy : 127.0.0.1
      `,
      env: {
        ALL_PROXY: 'socks5://localhost:10808',
        HTTP_PROXY: 'http://127.0.0.1:7890'
      },
      probePort: async (_host, port) => port === 7890 || port === 10808 || port === 6152
    })

    expect(candidates).toEqual([
      { protocol: 'socks5', host: '127.0.0.1', port: 7890, source: 'scutil' },
      { protocol: 'socks5', host: '127.0.0.1', port: 10808, source: 'env' },
      { protocol: 'http', host: '127.0.0.1', port: 6152, source: 'port-scan' }
    ])
  })

  it('includes Shadowrocket default HTTP port 1082 and prioritizes reachable managedNetworkProxyUrl', async () => {
    expect(COMMON_LOCAL_PROXY_PORTS).toContainEqual({ port: 1082, protocol: 'http' })

    const candidates = await detectLocalProxyCandidates({
      platform: 'darwin',
      managedNetworkProxyUrl: 'http://127.0.0.1:1082',
      readScutilProxy: async () => `
        SOCKSEnable : 1
        SOCKSPort : 7890
        SOCKSProxy : 127.0.0.1
      `,
      env: {
        ALL_PROXY: 'socks5://127.0.0.1:10808'
      },
      probePort: async (_host, port) => port === 1082 || port === 7890 || port === 10808
    })

    expect(candidates[0]).toEqual({
      protocol: 'http',
      host: '127.0.0.1',
      port: 1082,
      source: 'managed-network'
    })

    const fallbackCandidates = await detectLocalProxyCandidates({
      platform: 'darwin',
      managedNetworkProxyUrl: 'http://127.0.0.1:1082',
      readScutilProxy: async () => `
        SOCKSEnable : 1
        SOCKSPort : 7890
        SOCKSProxy : 127.0.0.1
      `,
      env: {},
      probePort: async (_host, port) => port === 7890
    })

    expect(fallbackCandidates).toEqual([
      { protocol: 'socks5', host: '127.0.0.1', port: 7890, source: 'scutil' }
    ])
  })
})
