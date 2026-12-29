import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import {
  parseClaudeStreamJsonRateLimitEvent,
  publishClaudeStreamJsonRateLimitEvent,
  setClaudeStreamJsonRateLimitListener
} from './claude-stream-json-rate-limit'

const fetchMock = vi.fn()

vi.mock('../../../network/proxy-settings', () => ({
  ensureElectronProxyFromEnvironment: vi.fn(async () => {})
}))

vi.mock('../../../network/http-client', () => ({
  getMainHttpClient: () => ({
    fetchClaude: fetchMock,
    fetch: fetchMock
  })
}))

vi.mock('../../rust-quota-aggregation-client', () => ({
  mapClaudeOAuthUsageViaRust: vi.fn(async () => ({
    provider: 'claude',
    session: null,
    weekly: null,
    updatedAt: 1,
    error: null,
    status: 'ok'
  }))
}))

afterEach(() => {
  fetchMock.mockReset()
  setClaudeStreamJsonRateLimitListener(null)
})

describe('Claude anti-ban P0: OAuth usage polling & passive stream-json rate_limit_event', () => {
  it('disables background Claude OAuth usage polling by default', () => {
    const defaults = getDefaultSettings('/tmp')
    expect(defaults.claudeOAuthUsageEnabled).toBe(false)
  })

  it('never sends hardcoded outdated claude-code/2.1.0 User-Agent on OAuth usage request', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({})
    })
    const { fetchClaudeOAuthUsage } = await import('./claude-oauth-usage-request')
    await fetchClaudeOAuthUsage('test-token')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, { headers?: Record<string, string> }]
    expect(url).toBe('https://api.anthropic.com/api/oauth/usage')
    expect(init.headers?.['User-Agent']).toBeUndefined()
    expect(init.headers?.Authorization).toBe('Bearer test-token')
  })

  it('passively parses and publishes Claude CLI stream-json rate_limit_event frames', () => {
    const received: unknown[] = []
    setClaudeStreamJsonRateLimitListener((event) => received.push(event))

    const parsed = parseClaudeStreamJsonRateLimitEvent(
      {
        type: 'rate_limit_event',
        session_id: 'sess-1',
        rate_limit_info: {
          status: 'allowed_warning',
          rateLimitType: 'five_hour',
          utilization: 0.72,
          resetsAt: 1760500000
        }
      },
      '/Users/demo/.claude'
    )
    expect(parsed).toEqual({
      configDir: '/Users/demo/.claude',
      paneKey: null,
      sessionId: 'sess-1',
      fiveHour: { used_percentage: 72, resets_at: 1760500000 },
      sevenDay: null
    })

    const published = publishClaudeStreamJsonRateLimitEvent(
      {
        type: 'rate_limit_event',
        session_id: 'sess-2',
        rate_limit_info: {
          status: 'rejected',
          rateLimitType: 'seven_day',
          resetsAt: 1760900000
        }
      },
      null
    )
    expect(published).toBe(true)
    expect(received).toEqual([
      {
        configDir: null,
        paneKey: null,
        sessionId: 'sess-2',
        fiveHour: null,
        sevenDay: { used_percentage: 100, resets_at: 1760900000 }
      }
    ])
  })

  it('reads both windows from the allowed event Claude CLI 2.1.358 emits', () => {
    // Captured from the CLI: no top-level utilization while usage is below the warning threshold.
    const allowed = {
      type: 'rate_limit_event',
      session_id: 'sess-3',
      rate_limit_info: {
        status: 'allowed',
        resetsAt: 1798552200,
        rateLimitType: 'five_hour',
        isUsingOverage: false,
        unifiedWindows: {
          five_hour: { utilization: 0.28, resetsAt: 1798552200, status: 'allowed' },
          seven_day: { utilization: 0.02, resetsAt: 1799002800, status: 'allowed' }
        }
      }
    }
    expect(parseClaudeStreamJsonRateLimitEvent(allowed, '/Users/demo/.claude')).toEqual({
      configDir: '/Users/demo/.claude',
      paneKey: null,
      sessionId: 'sess-3',
      fiveHour: { used_percentage: 28, resets_at: 1798552200 },
      sevenDay: { used_percentage: 2, resets_at: 1799002800 }
    })
  })
})
