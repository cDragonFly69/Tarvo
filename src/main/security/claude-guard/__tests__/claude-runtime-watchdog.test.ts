import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ClaudeRuntimeWatchdog,
  detectSameIpMultiAccountConcurrency,
  isPrivateOrLoopbackIp,
  parseLsofDirectPublicConnections,
  type ActiveClaudeSessionInfo
} from '../claude-runtime-watchdog'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('claude-runtime-watchdog parsers', () => {
  it('distinguishes loopback and private LAN addresses from public IPs', () => {
    expect(isPrivateOrLoopbackIp('127.0.0.1')).toBe(true)
    expect(isPrivateOrLoopbackIp('::1')).toBe(true)
    expect(isPrivateOrLoopbackIp('[::1]')).toBe(true)
    expect(isPrivateOrLoopbackIp('10.0.0.5')).toBe(true)
    expect(isPrivateOrLoopbackIp('172.16.4.2')).toBe(true)
    expect(isPrivateOrLoopbackIp('192.168.1.10')).toBe(true)
    expect(isPrivateOrLoopbackIp('198.18.0.2')).toBe(true)
    expect(isPrivateOrLoopbackIp('fe80::1')).toBe(true)
    expect(isPrivateOrLoopbackIp('::ffff:127.0.0.1')).toBe(true)

    expect(isPrivateOrLoopbackIp('160.79.104.10')).toBe(false)
    expect(isPrivateOrLoopbackIp('1.1.1.1')).toBe(false)
    expect(isPrivateOrLoopbackIp('2606:4700::6812:1020')).toBe(false)
  })

  it('parses lsof output and returns only direct public TCP connections from claude processes', () => {
    const sampleLsof = [
      'COMMAND   PID USER   FD   TYPE             DEVICE SIZE/OFF NODE NAME',
      'claude  1001 alice  21u  IPv4 0x1111111111111111      0t0  TCP 127.0.0.1:54001->127.0.0.1:7890 (ESTABLISHED)',
      'claude  1001 alice  22u  IPv6 0x2222222222222222      0t0  TCP [::1]:54002->[::1]:7890 (ESTABLISHED)',
      'claude  1001 alice  23u  IPv4 0x3333333333333333      0t0  TCP 192.168.1.5:54003->192.168.1.1:8080 (ESTABLISHED)',
      'claude  1001 alice  24u  IPv4 0x4444444444444444      0t0  TCP 192.168.1.5:54004->160.79.104.10:443 (ESTABLISHED)',
      'claude  1002 alice  25u  IPv6 0x5555555555555555      0t0  TCP [2001:db8::2]:54005->[2606:4700::6812:1020]:443 (ESTABLISHED)',
      'claude  1002 alice  26u  IPv4 0x6666666666666666      0t0  TCP 192.168.1.5:54006->160.79.104.11:443 (CLOSE_WAIT)',
      'node    2001 alice  27u  IPv4 0x7777777777777777      0t0  TCP 192.168.1.5:54007->160.79.104.12:443 (ESTABLISHED)'
    ].join('\n')

    const findings = parseLsofDirectPublicConnections(sampleLsof)
    expect(findings).toEqual([
      { pid: 1001, command: 'claude', remoteHost: '160.79.104.10', remotePort: 443 },
      { pid: 1002, command: 'claude', remoteHost: '2606:4700::6812:1020', remotePort: 443 }
    ])
  })

  it('detects >= 2 distinct non-API-key Claude subscription accounts on the same exit IP', () => {
    const sameIpTwoSubs: ActiveClaudeSessionInfo[] = [
      { sessionId: 's1', accountId: 'acct-a', authKind: 'subscription', exitIp: '91.245.92.38' },
      { sessionId: 's2', accountId: 'acct-b', authKind: 'subscription', exitIp: '91.245.92.38' }
    ]
    expect(detectSameIpMultiAccountConcurrency(sameIpTwoSubs)).toEqual({
      exitIp: '91.245.92.38',
      accountCount: 2
    })

    // Same account in two sessions is fine
    expect(
      detectSameIpMultiAccountConcurrency([
        { sessionId: 's1', accountId: 'acct-a', authKind: 'subscription', exitIp: '91.245.92.38' },
        { sessionId: 's2', accountId: 'acct-a', authKind: 'subscription', exitIp: '91.245.92.38' }
      ])
    ).toBeNull()

    // API-key accounts are excluded
    expect(
      detectSameIpMultiAccountConcurrency([
        { sessionId: 's1', accountId: 'acct-a', authKind: 'subscription', exitIp: '91.245.92.38' },
        { sessionId: 's2', accountId: 'api-1', authKind: 'api-key', exitIp: '91.245.92.38' }
      ])
    ).toBeNull()

    // Two accounts on different exit IPs are fine
    expect(
      detectSameIpMultiAccountConcurrency([
        { sessionId: 's1', accountId: 'acct-a', authKind: 'subscription', exitIp: '91.245.92.38' },
        { sessionId: 's2', accountId: 'acct-b', authKind: 'subscription', exitIp: '45.12.33.10' }
      ])
    ).toBeNull()
  })
})

describe('ClaudeRuntimeWatchdog lifecycle', () => {
  it('polls only when window is visible and active Claude sessions exist, and auto-pauses when hidden', async () => {
    vi.useFakeTimers()
    let sessions: ActiveClaudeSessionInfo[] = []
    const runLsof = vi.fn(
      async () =>
        'claude 999 user 10u IPv4 0x1 0t0 TCP 192.168.1.2:50000->160.79.104.10:443 (ESTABLISHED)\n'
    )
    const onUpdate = vi.fn()

    const watchdog = new ClaudeRuntimeWatchdog({
      getActiveClaudeSessions: () => sessions,
      runLsof,
      platform: 'darwin',
      intervalMs: 25_000,
      now: () => 1_700_000_000_000,
      onUpdate
    })

    // Window visible with 0 sessions -> timer stays stopped
    watchdog.setWindowVisible(true)
    expect(watchdog.isTimerRunning()).toBe(false)
    expect(runLsof).not.toHaveBeenCalled()

    // Session starts while window is visible -> timer starts and runs immediate check
    sessions = [
      { sessionId: 'p1', accountId: 'acct-a', authKind: 'subscription', exitIp: '91.245.92.38' },
      { sessionId: 'p2', accountId: 'acct-b', authKind: 'subscription', exitIp: '91.245.92.38' }
    ]
    watchdog.syncActivity()
    expect(watchdog.isTimerRunning()).toBe(true)

    await vi.advanceTimersByTimeAsync(1)
    expect(runLsof).toHaveBeenCalledTimes(1)
    expect(watchdog.getSnapshot().alerts.map((a) => a.kind)).toEqual([
      'direct-bypass',
      'same-ip-multi-account'
    ])
    expect(onUpdate).toHaveBeenCalledTimes(1)

    // Advances 25s -> runs second poll
    await vi.advanceTimersByTimeAsync(25_000)
    expect(runLsof).toHaveBeenCalledTimes(2)

    // Window hidden -> timer immediately pauses and no more polls fire
    watchdog.setWindowVisible(false)
    expect(watchdog.isTimerRunning()).toBe(false)
    await vi.advanceTimersByTimeAsync(100_000)
    expect(runLsof).toHaveBeenCalledTimes(2)

    // Window visible again, then sessions drop to 0 -> auto-pauses
    watchdog.setWindowVisible(true)
    expect(watchdog.isTimerRunning()).toBe(true)
    sessions = []
    watchdog.syncActivity()
    expect(watchdog.isTimerRunning()).toBe(false)

    watchdog.dispose()
  })
})
