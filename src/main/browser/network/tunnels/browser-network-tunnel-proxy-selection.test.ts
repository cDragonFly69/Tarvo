import { describe, expect, it } from 'vitest'
import { selectBrowserNetworkTunnelProxy } from './browser-network-tunnel-proxy-selection'

describe('selectBrowserNetworkTunnelProxy', () => {
  it('accepts socks5h settings proxies and normalizes them to a socks5 tunnel', () => {
    const selected = selectBrowserNetworkTunnelProxy(
      { host: 'example.com', port: 443 },
      {
        httpProxyUrl: 'socks5h://user:pass@127.0.0.1:1080',
        httpProxyBypassRules: ''
      },
      {}
    )
    expect(selected.kind).toBe('socks5')
    if (selected.kind !== 'socks5') {
      return
    }
    expect(selected.url.toString()).toBe('socks5://user:pass@127.0.0.1:1080')
    expect(selected.url.protocol).toBe('socks5:')
  })

  it('still accepts socks5 and http proxies', () => {
    expect(
      selectBrowserNetworkTunnelProxy(
        { host: 'example.com', port: 443 },
        { httpProxyUrl: 'socks5://127.0.0.1:1080' },
        {}
      )
    ).toMatchObject({ kind: 'socks5' })
    expect(
      selectBrowserNetworkTunnelProxy(
        { host: 'example.com', port: 443 },
        { httpProxyUrl: 'http://127.0.0.1:8080' },
        {}
      )
    ).toMatchObject({ kind: 'http' })
  })
})
