import { describe, expect, it } from 'vitest'
import {
  buildConfiguredProxyEnv,
  isDisallowedNoProxyRule,
  isProtectedAiDomain,
  sanitizeNoProxyRules
} from './network-proxy'

describe('NO_PROXY boundary guard', () => {
  it('identifies protected AI provider domains and subdomains', () => {
    for (const host of [
      'anthropic.com',
      'api.anthropic.com',
      'claude.ai',
      'api.openai.com',
      'chatgpt.com',
      'generativelanguage.googleapis.com',
      'x.ai',
      'api.x.ai',
      'github.com',
      'api.github.com',
      'api.deepseek.com'
    ]) {
      expect(isProtectedAiDomain(host)).toBe(true)
    }
    for (const host of ['localhost', '127.0.0.1', '::1', 'corp.internal', 'my-host.local']) {
      expect(isProtectedAiDomain(host)).toBe(false)
    }
  })

  it('rejects universal wildcards, TLD wildcards, and AI provider bypass rules', () => {
    for (const rule of [
      '*',
      '.*',
      '*.*',
      '*.com',
      '.ai',
      'anthropic.com',
      '.anthropic.com',
      '*.anthropic.com',
      'api.anthropic.com:443',
      'claude.ai',
      '*.openai.com',
      'chatgpt.com',
      '*.googleapis.com',
      'x.ai',
      'github.com',
      '*anthropic*',
      '*.deepseek.com'
    ]) {
      expect(isDisallowedNoProxyRule(rule)).toBe(true)
    }
    for (const rule of [
      'localhost',
      '127.0.0.1',
      '::1',
      '*.local',
      '10.0.0.0/8',
      '.corp.internal'
    ]) {
      expect(isDisallowedNoProxyRule(rule)).toBe(false)
    }
  })

  it('strips disallowed entries while keeping loopback and safe LAN rules', () => {
    const sanitized = sanitizeNoProxyRules(
      '*, localhost, anthropic.com, *.openai.com, claude.ai, 127.0.0.1, github.com, .corp.internal, *.com, x.ai',
      { separator: ',', includeLoopback: true }
    )
    expect(sanitized).toBe('localhost,127.0.0.1,.corp.internal,::1')
  })

  it('injects NODE_USE_ENV_PROXY=1 and strips AI domains in buildConfiguredProxyEnv', () => {
    const env = buildConfiguredProxyEnv({
      httpProxyUrl: 'http://127.0.0.1:7890',
      httpProxyBypassRules: 'localhost;*;anthropic.com;*.openai.com;10.0.0.0/8;github.com'
    })
    expect(env).toMatchObject({
      HTTP_PROXY: 'http://127.0.0.1:7890',
      HTTPS_PROXY: 'http://127.0.0.1:7890',
      ALL_PROXY: 'http://127.0.0.1:7890',
      http_proxy: 'http://127.0.0.1:7890',
      https_proxy: 'http://127.0.0.1:7890',
      all_proxy: 'http://127.0.0.1:7890',
      NODE_USE_ENV_PROXY: '1',
      NO_PROXY: 'localhost,10.0.0.0/8',
      no_proxy: 'localhost,10.0.0.0/8'
    })
  })
})
