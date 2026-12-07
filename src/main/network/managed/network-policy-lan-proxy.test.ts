import { describe, expect, it } from 'vitest'
import { privateLanHost } from './network-policy'

/** 复刻 network-service.ts proxyFor 的判定，锁住“内网是否走代理”的语义。 */
function proxiedHostRebuild(
  host: string,
  source: 'claude' | 'app',
  settings: { mode: 'auto' | 'proxy' | 'inherit' | 'direct'; strictProxy: boolean }
): boolean {
  if (host === '127.0.0.1' || host === 'localhost') {
    return false
  }
  if (source === 'claude' && privateLanHost(host) && settings.mode !== 'proxy') {
    return false
  }
  if (source === 'claude') {
    return settings.mode === 'proxy' || settings.mode === 'auto'
  }
  return settings.strictProxy
}

describe('私有网段与代理', () => {
  it('192.168/10/172.16 判为内网', () => {
    expect(privateLanHost('192.168.0.103')).toBe(true)
    expect(privateLanHost('10.1.2.3')).toBe(true)
    expect(privateLanHost('172.16.0.5')).toBe(true)
    expect(privateLanHost('anyrouter.top')).toBe(false)
  })

  it('mode=proxy 时内网网关也走代理（经代理才能到达的局域网模型服务）', () => {
    expect(
      proxiedHostRebuild('192.168.0.103', 'claude', { mode: 'proxy', strictProxy: false })
    ).toBe(true)
  })

  it('mode=auto 时内网仍然豁免，避免把局域网流量绕去系统代理', () => {
    expect(
      proxiedHostRebuild('192.168.0.103', 'claude', { mode: 'auto', strictProxy: false })
    ).toBe(false)
  })

  it('公网地址两种模式都走代理', () => {
    expect(
      proxiedHostRebuild('anyrouter.top', 'claude', { mode: 'proxy', strictProxy: false })
    ).toBe(true)
    expect(
      proxiedHostRebuild('anyrouter.top', 'claude', { mode: 'auto', strictProxy: false })
    ).toBe(true)
  })

  it('回环地址永远不代理', () => {
    expect(proxiedHostRebuild('127.0.0.1', 'claude', { mode: 'proxy', strictProxy: false })).toBe(
      false
    )
  })
})
