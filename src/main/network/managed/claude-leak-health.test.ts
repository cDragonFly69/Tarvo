import { beforeEach, describe, expect, it, vi } from 'vitest'

const { runProcessMock } = vi.hoisted(() => ({
  runProcessMock: vi.fn()
}))

vi.mock('@tavro/process-host', () => ({
  runProcess: runProcessMock
}))

import { checkSystemDns, invalidateSystemDnsCache } from './claude-leak-health'

describe('checkSystemDns cache semantics', () => {
  beforeEach(() => {
    invalidateSystemDnsCache()
    runProcessMock.mockReset()
  })

  it('caches successful DNS reads, bypasses cache on forceRefresh, and invalidates immediately', async () => {
    if (process.platform !== 'darwin') {
      return
    }
    runProcessMock
      .mockResolvedValueOnce({
        code: 0,
        timedOut: false,
        outputTruncated: false,
        stdout: 'resolver #1\n  nameserver[0] : 198.18.0.2\n',
        stderr: ''
      })
      .mockResolvedValueOnce({
        code: 0,
        timedOut: false,
        outputTruncated: false,
        stdout: 'resolver #1\n  nameserver[0] : 192.168.1.1\n',
        stderr: ''
      })
      .mockResolvedValueOnce({
        code: 0,
        timedOut: false,
        outputTruncated: false,
        stdout: 'resolver #1\n  nameserver[0] : 127.0.0.1\n',
        stderr: ''
      })

    const first = await checkSystemDns()
    expect(first.status).toBe('ok')
    expect(runProcessMock).toHaveBeenCalledTimes(1)

    // Subsequent call within TTL hits cache.
    const cached = await checkSystemDns()
    expect(cached).toEqual(first)
    expect(runProcessMock).toHaveBeenCalledTimes(1)

    // forceRefresh penetrates cache and updates it with fresh result.
    const forced = await checkSystemDns({ forceRefresh: true })
    expect(forced.status).toBe('warn')
    expect(runProcessMock).toHaveBeenCalledTimes(2)

    const cachedAfterForce = await checkSystemDns()
    expect(cachedAfterForce).toEqual(forced)
    expect(runProcessMock).toHaveBeenCalledTimes(2)

    // invalidateSystemDnsCache clears cache immediately.
    invalidateSystemDnsCache()
    const afterInvalidate = await checkSystemDns()
    expect(afterInvalidate.status).toBe('ok')
    expect(runProcessMock).toHaveBeenCalledTimes(3)
  })

  it('does not cache fallback results when scutil fails', async () => {
    if (process.platform !== 'darwin') {
      return
    }
    runProcessMock
      .mockResolvedValueOnce({
        code: 1,
        timedOut: false,
        outputTruncated: false,
        stdout: '',
        stderr: 'scutil failed'
      })
      .mockResolvedValueOnce({
        code: 0,
        timedOut: false,
        outputTruncated: false,
        stdout: 'resolver #1\n  nameserver[0] : 198.18.0.2\n',
        stderr: ''
      })

    const failed = await checkSystemDns()
    expect(failed.status).toBe('warn')
    expect(failed.summary).toBe('无法读取系统 DNS 配置')
    expect(runProcessMock).toHaveBeenCalledTimes(1)

    // Next call must not reuse the error fallback; it re-queries scutil.
    const recovered = await checkSystemDns()
    expect(recovered.status).toBe('ok')
    expect(runProcessMock).toHaveBeenCalledTimes(2)
  })
})
