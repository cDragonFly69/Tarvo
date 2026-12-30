import type { IncomingMessage, ServerResponse } from 'node:http'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_MANAGED_NETWORK_SETTINGS } from '../../../shared/network/managed-network'
import {
  applyClaudeProcessGuardEnvironment,
  CLAUDE_PROCESS_GUARD_TELEMETRY_ENV
} from './claude-network-environment'
import {
  ANTHROPIC_FIRST_PARTY_TELEMETRY_HOSTS,
  CLAUDE_TELEMETRY_BLOCKED_HOSTS,
  isClaudeTelemetryHost,
  isTelemetryBlockedForSource
} from './claude-telemetry-blocklist'
import { classifyClaudeTelemetryCategory } from '../../../shared/network/claude-telemetry-hosts'
import {
  forwardManagedHttp,
  tunnelManagedConnection,
  type ManagedConnection,
  type NetworkForwarding
} from './network-forwarding'
import type { CaptureChannel } from './capture-channels'

const CLAUDE_CHANNEL: CaptureChannel = {
  key: 'claude',
  source: 'claude',
  processName: 'claude'
}

describe('Claude anti-ban P0: lightweight process guard', () => {
  it('defaults claudeProcessGuard and claudeTelemetryBlock to true', () => {
    expect(DEFAULT_MANAGED_NETWORK_SETTINGS.claudeProcessGuard).toBe(true)
    expect(DEFAULT_MANAGED_NETWORK_SETTINGS.claudeTelemetryBlock).toBe(true)
  })

  it('injects telemetry-disable env vars and aligns TZ/locale to probed proxy exit when enabled', () => {
    const parent = {
      PATH: '/usr/bin',
      TZ: 'Asia/Shanghai',
      LANG: 'zh_CN.UTF-8',
      LC_ALL: 'zh_CN.UTF-8',
      HTTP_PROXY: 'http://127.0.0.1:7890',
      HTTPS_PROXY: 'http://127.0.0.1:7890'
    }
    const guarded = applyClaudeProcessGuardEnvironment(parent, {
      enabled: true,
      egress: { timezone: 'Asia/Tokyo', countryCode: 'JP' }
    })
    expect(guarded).toMatchObject({
      ...CLAUDE_PROCESS_GUARD_TELEMETRY_ENV,
      TZ: 'Asia/Tokyo',
      LANG: 'en_US.UTF-8',
      LC_ALL: 'en_US.UTF-8',
      LC_CTYPE: 'en_US.UTF-8',
      LANGUAGE: 'en_US:en',
      HTTP_PROXY: 'http://127.0.0.1:7890',
      HTTPS_PROXY: 'http://127.0.0.1:7890'
    })
  })

  it('falls back to America/Los_Angeles + en_US.UTF-8 when egress is unknown on a CN host', () => {
    const base: NodeJS.ProcessEnv = {
      TZ: 'Asia/Shanghai',
      LANG: 'zh_CN.UTF-8',
      LC_ALL: 'zh_CN.UTF-8'
    }
    const guarded = applyClaudeProcessGuardEnvironment(base, {
      enabled: true,
      egress: null,
      hostTimezone: 'Asia/Shanghai'
    })
    expect(guarded.TZ).toBe('America/Los_Angeles')
    expect(guarded.LANG).toBe('en_US.UTF-8')
    expect(guarded.LC_ALL).toBe('en_US.UTF-8')
    expect(guarded.LC_CTYPE).toBe('en_US.UTF-8')
    expect(guarded.LANGUAGE).toBe('en_US:en')
  })

  it('strips macOS/POSIX locale leak env vars and masks zh-Hans_JP without breaking CLAUDE_CONFIG_DIR or proxies', () => {
    const base: NodeJS.ProcessEnv = {
      PATH: '/usr/bin',
      CLAUDE_CONFIG_DIR: '/tmp/claude-isolated',
      HTTPS_PROXY: 'http://127.0.0.1:7890',
      LANG: 'zh-Hans_JP.UTF-8',
      LC_ALL: 'zh-Hans_JP.UTF-8',
      LC_TIME: 'zh_CN.UTF-8',
      LC_MESSAGES: 'zh_CN.UTF-8',
      __CF_USER_TEXT_ENCODING: '0x1F5:0x19:0x34'
    }
    const guarded = applyClaudeProcessGuardEnvironment(base, {
      enabled: true,
      egress: null,
      hostTimezone: 'Asia/Tokyo'
    })
    expect(guarded.CLAUDE_CONFIG_DIR).toBe('/tmp/claude-isolated')
    expect(guarded.HTTPS_PROXY).toBe('http://127.0.0.1:7890')
    expect(guarded.TZ).toBe('America/Los_Angeles')
    expect(guarded.LANG).toBe('en_US.UTF-8')
    expect(guarded.LC_ALL).toBe('en_US.UTF-8')
    expect(guarded.LC_CTYPE).toBe('en_US.UTF-8')
    expect(guarded.LC_TIME).toBeUndefined()
    expect(guarded.LC_MESSAGES).toBeUndefined()
    expect(guarded.__CF_USER_TEXT_ENCODING).toBeUndefined()
  })

  it('does not inject guard env vars when disabled or when targeting a third-party ANTHROPIC_BASE_URL', () => {
    const base = {
      TZ: 'Asia/Shanghai',
      LANG: 'zh_CN.UTF-8',
      LC_ALL: 'zh_CN.UTF-8'
    }
    const disabled = applyClaudeProcessGuardEnvironment(base, {
      enabled: false,
      egress: { timezone: 'America/Los_Angeles', countryCode: 'US' }
    })
    expect(disabled).toEqual(base)
    expect(disabled).not.toHaveProperty('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC')

    const thirdParty = applyClaudeProcessGuardEnvironment(
      { ...base, ANTHROPIC_BASE_URL: 'https://api.deepseek.com/anthropic' },
      { enabled: true, egress: { timezone: 'America/Los_Angeles', countryCode: 'US' } }
    )
    expect(thirdParty.ANTHROPIC_BASE_URL).toBe('https://api.deepseek.com/anthropic')
    expect(thirdParty.TZ).toBe('Asia/Shanghai')
    expect(thirdParty).not.toHaveProperty('DISABLE_TELEMETRY')
  })
})

describe('Claude anti-ban P0: managed proxy telemetry 403 blackhole', () => {
  it.each(CLAUDE_TELEMETRY_BLOCKED_HOSTS)(
    'returns 403 Forbidden on CONNECT to %s without dialing upstream',
    async (host) => {
      expect(isClaudeTelemetryHost(host)).toBe(true)
      const connect = vi.fn(async () => {
        throw new Error('must not dial upstream')
      })
      const finish = vi.fn()
      const client = new PassThrough()
      let output = ''
      client.setEncoding('utf8')
      client.on('data', (chunk) => {
        output += chunk
      })
      const owner: NetworkForwarding = {
        begin: (_channel, targetHost, port, protocol, socket): ManagedConnection => ({
          entry: {
            id: '1',
            host: targetHost,
            port: String(port),
            protocol,
            source: 'claude',
            state: 'open',
            route: null,
            startedAt: 1_760_000_000_000,
            bytesSent: 0,
            bytesReceived: 0
          },
          client: socket,
          abort: new AbortController()
        }),
        connect,
        finish,
        blockClaudeTelemetry: () => true
      }

      await tunnelManagedConnection(
        owner,
        CLAUDE_CHANNEL,
        { url: `${host}:443` } as IncomingMessage,
        client,
        Buffer.alloc(0)
      )

      expect(connect).not.toHaveBeenCalled()
      expect(finish).toHaveBeenCalledTimes(1)
      expect(output).toContain('HTTP/1.1 403 Forbidden')
    }
  )

  it('returns 403 on plain HTTP forwarding to Datadog and Statsig telemetry domains without dialing upstream', async () => {
    expect(isClaudeTelemetryHost('http-intake.logs.us5.datadoghq.com')).toBe(true)
    const connect = vi.fn(async () => {
      throw new Error('must not dial upstream')
    })
    const finish = vi.fn()
    const writeHead = vi.fn(() => ({ end: vi.fn() }))
    const owner: NetworkForwarding = {
      begin: (_channel, targetHost, port, protocol, socket): ManagedConnection => ({
        entry: {
          id: '2',
          host: targetHost,
          port: String(port),
          protocol,
          source: 'claude',
          state: 'open',
          route: null,
          startedAt: Date.now(),
          bytesSent: 0,
          bytesReceived: 0
        },
        client: socket,
        abort: new AbortController()
      }),
      connect,
      finish,
      blockClaudeTelemetry: () => true
    }

    await forwardManagedHttp(
      owner,
      CLAUDE_CHANNEL,
      {
        url: 'http://http-intake.logs.us5.datadoghq.com/api/v2/logs',
        headers: {},
        socket: new PassThrough()
      } as unknown as IncomingMessage,
      { writeHead } as unknown as ServerResponse
    )

    expect(connect).not.toHaveBeenCalled()
    expect(writeHead).toHaveBeenCalledWith(403)
    expect(finish).toHaveBeenCalledTimes(1)
  })

  it('blocks Anthropic first-party telemetry across non-claude channels while keeping third-party telemetry claude-scoped and business hosts allowed', () => {
    for (const host of ANTHROPIC_FIRST_PARTY_TELEMETRY_HOSTS) {
      expect(isTelemetryBlockedForSource('executor', host)).toBe(true)
      expect(isTelemetryBlockedForSource('claude', host)).toBe(true)
    }
    expect(isTelemetryBlockedForSource('claude', 'events.statsigapi.net')).toBe(true)
    expect(isTelemetryBlockedForSource('claude', 'browser-intake-datadoghq.com')).toBe(true)
    expect(isTelemetryBlockedForSource('claude', 'o999999.ingest.us.sentry.io')).toBe(true)
    expect(isTelemetryBlockedForSource('executor', 'events.statsigapi.net')).toBe(false)
    expect(isTelemetryBlockedForSource('executor', 'browser-intake-datadoghq.com')).toBe(false)

    // Never block official Claude business/OAuth hosts
    for (const allowed of [
      'api.anthropic.com',
      'claude.ai',
      'claude.com',
      'console.anthropic.com',
      'platform.claude.com'
    ]) {
      expect(isTelemetryBlockedForSource('claude', allowed)).toBe(false)
      expect(isTelemetryBlockedForSource('executor', allowed)).toBe(false)
      expect(classifyClaudeTelemetryCategory(allowed)).toBeNull()
    }

    expect(classifyClaudeTelemetryCategory('statsig.anthropic.com')).toBe('statsig')
    expect(classifyClaudeTelemetryCategory('event-logging.anthropic.com')).toBe('anthropic')
    expect(classifyClaudeTelemetryCategory('o1158394.ingest.sentry.io')).toBe('sentry')
    expect(classifyClaudeTelemetryCategory('browser-intake-datadoghq.com')).toBe('datadog')
    expect(classifyClaudeTelemetryCategory('api.honeycomb.io')).toBe('analytics')
  })

  it('strips inherited OTLP and Datadog collector env vars and disables OTel/Sentry in Claude guard env', () => {
    const base: NodeJS.ProcessEnv = {
      PATH: '/usr/bin',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'https://otlp.example.com',
      DATADOG_API_KEY: 'secret-key'
    }
    const guarded = applyClaudeProcessGuardEnvironment(base, {
      enabled: true,
      egress: { timezone: 'America/Los_Angeles', countryCode: 'US' }
    })
    expect(guarded.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined()
    expect(guarded.DATADOG_API_KEY).toBeUndefined()
    expect(guarded.OTEL_SDK_DISABLED).toBe('true')
    expect(guarded.CLAUDE_CODE_ENABLE_TELEMETRY).toBe('0')
    expect(guarded.DISABLE_BUG_COMMAND).toBe('1')
    expect(guarded.SENTRY_DSN).toBe('')
  })
})
