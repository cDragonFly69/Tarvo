import { expect, test } from 'vitest'
import {
  captureChannel,
  captureChannelForAgent,
  captureChannelForProvider,
  displayProcessName
} from './capture-channels'
import {
  hostMatchesBypassRules,
  resolveCaptureRoute,
  selectCaptureUpstreamPolicy
} from './capture-route'
import { preferCaptureBridgeDecision } from '../../cc-switch/cc-switch-bridge-network'

test('bypass rules match exact hosts, wildcards, CIDR ranges, local hosts and ports while protecting AI domains', () => {
  expect(hostMatchesBypassRules('api.example.com', 443, 'api.example.com')).toBe(true)
  expect(hostMatchesBypassRules('chat.example.com', 443, '*.example.com')).toBe(true)
  expect(hostMatchesBypassRules('example.com', 443, '*.example.com')).toBe(false)
  expect(hostMatchesBypassRules('api.deepseek.com', 443, 'api.deepseek.com')).toBe(false)
  expect(hostMatchesBypassRules('api.anthropic.com', 443, '*.anthropic.com')).toBe(false)
  expect(hostMatchesBypassRules('api.openai.com', 443, '*')).toBe(false)
  expect(hostMatchesBypassRules('10.1.2.3', 443, '10.0.0.0/8')).toBe(true)
  expect(hostMatchesBypassRules('192.168.0.5', 443, '10.0.0.0/8')).toBe(false)
  expect(hostMatchesBypassRules('internal', 80, '<local>')).toBe(true)
  expect(hostMatchesBypassRules('internal.example', 80, '<local>')).toBe(false)
  expect(hostMatchesBypassRules('example.com', 80, 'example.com:443')).toBe(false)
  expect(hostMatchesBypassRules('example.com', 443, 'example.com:443')).toBe(true)
  expect(hostMatchesBypassRules('anything.example', 443, '*')).toBe(true)
})

test('capture route picks settings over system and environment proxies and masks credentials', () => {
  const route = resolveCaptureRoute({
    host: 'api.deepseek.com',
    port: 443,
    targetProtocol: 'https',
    proxySettings: {
      httpProxyUrl: 'http://capture-user:capture-secret@127.0.0.1:7890',
      httpProxyBypassRules: ''
    },
    env: { HTTPS_PROXY: 'http://env.invalid:1111' },
    systemProxy: {
      kind: 'environment',
      env: { HTTPS_PROXY: 'http://system.invalid:2222', NO_PROXY: '' },
      omittedBypassRules: 0
    }
  })
  expect(route).toEqual({
    route: 'proxy',
    proxyUrl: 'http://capture-user:capture-secret@127.0.0.1:7890',
    proxyEndpoint: 'http://127.0.0.1:7890'
  })
  expect(route.route === 'proxy' ? route.proxyEndpoint : '').not.toContain('capture-secret')
})

test('capture routes bypassed hosts direct and honours system proxy before environment', () => {
  const system = {
    kind: 'environment' as const,
    env: {
      HTTP_PROXY: 'http://http-system.invalid:1111',
      HTTPS_PROXY: 'http://https-system.invalid:2222',
      NO_PROXY: 'localhost,.internal.example'
    },
    omittedBypassRules: 0
  }
  expect(
    resolveCaptureRoute({
      host: 'api.anthropic.com',
      port: 443,
      targetProtocol: 'https',
      proxySettings: null,
      env: { HTTPS_PROXY: 'http://env.invalid:3333' },
      systemProxy: system
    })
  ).toEqual({
    route: 'proxy',
    proxyUrl: 'http://https-system.invalid:2222',
    proxyEndpoint: 'http://https-system.invalid:2222'
  })
  expect(
    resolveCaptureRoute({
      host: 'model.internal.example',
      port: 443,
      targetProtocol: 'https',
      proxySettings: null,
      env: {},
      systemProxy: system
    })
  ).toEqual({ route: 'direct' })
  expect(
    resolveCaptureRoute({
      host: 'api.anthropic.com',
      port: 443,
      targetProtocol: 'https',
      proxySettings: {
        httpProxyUrl: 'http://proxy.invalid:8080',
        httpProxyBypassRules: '*.anthropic.com'
      },
      env: {},
      systemProxy: { kind: 'none' }
    })
  ).toEqual({
    route: 'proxy',
    proxyUrl: 'http://proxy.invalid:8080',
    proxyEndpoint: 'http://proxy.invalid:8080'
  })
})

test('unsupported upstream schemes do not break capture routing and loopback stays direct', () => {
  expect(
    selectCaptureUpstreamPolicy({
      proxySettings: { httpProxyUrl: 'socks5://127.0.0.1:1080', httpProxyBypassRules: '' },
      env: {}
    })
  ).toEqual({ kind: 'unsupported', reason: 'unsupported-proxy-scheme' })
  expect(
    selectCaptureUpstreamPolicy({
      proxySettings: null,
      env: { HTTPS_PROXY: 'socks://127.0.0.1:1080' }
    }).kind
  ).toBe('unsupported')
  expect(
    resolveCaptureRoute({
      host: 'api.deepseek.com',
      port: 443,
      targetProtocol: 'https',
      proxySettings: null,
      env: { HTTPS_PROXY: 'http://proxy.invalid:8080' },
      systemProxy: { kind: 'unsupported', reason: 'pac' }
    })
  ).toEqual({
    route: 'proxy',
    proxyUrl: 'http://proxy.invalid:8080',
    proxyEndpoint: 'http://proxy.invalid:8080'
  })
  expect(
    resolveCaptureRoute({
      host: 'api.deepseek.com',
      port: 443,
      targetProtocol: 'https',
      proxySettings: null,
      env: {},
      systemProxy: { kind: 'unsupported', reason: 'pac' }
    })
  ).toEqual({ route: 'direct' })
  expect(
    resolveCaptureRoute({
      host: '127.0.0.1',
      port: 80,
      targetProtocol: 'http',
      proxySettings: { httpProxyUrl: 'http://proxy.invalid:8080', httpProxyBypassRules: '' },
      env: {}
    })
  ).toEqual({ route: 'direct' })
  expect(
    resolveCaptureRoute({
      host: 'api.deepseek.com',
      port: 443,
      targetProtocol: 'https',
      proxySettings: null,
      env: { HTTPS_PROXY: 'http://env.invalid:3333' },
      systemProxy: { kind: 'none' }
    })
  ).toEqual({
    route: 'proxy',
    proxyUrl: 'http://env.invalid:3333',
    proxyEndpoint: 'http://env.invalid:3333'
  })
})

test('private LAN and unspecified destinations bypass the upstream proxy', () => {
  for (const host of [
    '10.0.0.5',
    '172.16.5.4',
    '192.168.1.20',
    '169.254.1.9',
    'router.local',
    '0.0.0.0',
    '::'
  ]) {
    expect(
      resolveCaptureRoute({
        host,
        port: 443,
        targetProtocol: 'https',
        proxySettings: { httpProxyUrl: 'http://proxy.invalid:8080', httpProxyBypassRules: '' },
        env: {}
      })
    ).toEqual({ route: 'direct' })
  }
})

test('provider routing source follows provider.app while host heuristics only label the display', () => {
  expect(captureChannelForAgent('claude')).toBe('claude')
  expect(captureChannelForAgent('codex')).toBe('codex')
  expect(captureChannelForAgent('antigravity')).toBe('agy')
  expect(captureChannelForAgent('dsh')).toBe('deepseek')
  expect(captureChannelForAgent(undefined, '/usr/local/bin/agy', ['acp'])).toBe('agy')
  expect(captureChannelForAgent(undefined, 'node', ['/opt/claude-code/cli.js'])).toBe('claude')
  expect(
    captureChannelForProvider({
      app: 'antigravity',
      baseURL: 'https://daily-cloudcode-pa.googleapis.com'
    })
  ).toBe('agy')
  expect(captureChannelForProvider({ app: 'codex', baseURL: 'https://api.deepseek.com/v1' })).toBe(
    'deepseek'
  )
  const claudeVendor = captureChannelForProvider(
    { app: 'claude', baseURL: 'https://open.bigmodel.cn/api' },
    { claudeRoute: true }
  )
  expect(claudeVendor).toBe('claude-zhipu')
  expect(captureChannel(claudeVendor)).toMatchObject({ source: 'claude', processName: 'Zhipu' })
  const claudeWithoutRoute = captureChannelForProvider(
    { app: 'claude', baseURL: 'https://open.bigmodel.cn/api' },
    { claudeRoute: false }
  )
  expect(claudeWithoutRoute).toBe('zhipu')
  expect(captureChannel(claudeWithoutRoute).source).toBe('executor')
  expect(captureChannelForProvider({ app: 'codex', baseURL: 'https://api.openai.com/v1' })).toBe(
    'openai'
  )
  const nonClaudeAnthropic = captureChannelForProvider(
    { app: 'codex', baseURL: 'https://api.anthropic.com/v1' },
    { claudeRoute: false }
  )
  expect(nonClaudeAnthropic).toBe('agent-claude')
  expect(captureChannel(nonClaudeAnthropic)).toMatchObject({
    source: 'executor',
    processName: 'Claude'
  })
  expect(captureChannelForProvider({ app: 'claude', baseURL: 'https://api.anthropic.com' })).toBe(
    'claude'
  )
  expect(captureChannel('claude').source).toBe('claude')
  expect(displayProcessName('/usr/bin/agy --token fixture-secret')).toBe('agy')
  expect(displayProcessName('claude')).toBe('Claude')
  expect(displayProcessName('dsh')).toBe('DeepSeek')
})

test('bridge network switches native routes to the capture endpoint but never overrides delegate', () => {
  expect(
    preferCaptureBridgeDecision(
      { mode: 'native', proxyURL: 'http://upstream.invalid:8080', proxyBypass: 'localhost' },
      'http://127.0.0.1:43111'
    )
  ).toEqual({
    mode: 'native',
    proxyURL: 'http://127.0.0.1:43111',
    proxyBypass: 'localhost,127.0.0.1,::1'
  })
  expect(preferCaptureBridgeDecision({ mode: 'delegate' }, 'http://127.0.0.1:43111')).toEqual({
    mode: 'delegate'
  })
  expect(preferCaptureBridgeDecision({ mode: 'native' }, undefined)).toEqual({ mode: 'native' })
})

test('treats a pure SOCKS system proxy as unsupported capture upstream instead of direct', () => {
  expect(
    selectCaptureUpstreamPolicy({
      proxySettings: null,
      env: {},
      systemProxy: {
        kind: 'environment',
        omittedBypassRules: 0,
        env: {
          ALL_PROXY: 'socks5://127.0.0.1:1080',
          all_proxy: 'socks5://127.0.0.1:1080',
          NO_PROXY: '',
          no_proxy: ''
        }
      },
      targetProtocol: 'https'
    })
  ).toEqual({ kind: 'unsupported', reason: 'unsupported-proxy-scheme' })
})
