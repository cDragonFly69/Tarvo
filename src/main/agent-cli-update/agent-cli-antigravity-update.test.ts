import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as waitForProcess } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'

type FakePin = {
  version: string
  url: string
  archiveSha512: string
  archiveBytes: number
  format: 'tar.gz'
  executables: string[]
}

type FakeFetch = (url: string, init?: RequestInit) => Promise<Response>
type ProgressEntry = {
  percent: number
  stage?: string
  downloadedBytes?: number
  totalBytes?: number
}

const state = vi.hoisted(() => ({
  pin: undefined as FakePin | undefined,
  fetch: undefined as FakeFetch | undefined
}))

vi.mock('../network/http-client', () => ({
  fetchMainHttpClientProxied: (url: string, init?: RequestInit) => state.fetch!(url, init)
}))

vi.mock('../antigravity/agy-managed-runtime', () => ({
  AGY_MANAGED_CLI: {
    available: () => true,
    runtime: {
      pin: () => state.pin,
      refreshPin: async () => null
    }
  }
}))

import { downloadAntigravityArchive } from './agent-cli-antigravity-download'
import { updateAntigravityOwnCli } from './agent-cli-antigravity-update'

let dir = ''
afterEach(() => {
  vi.useRealTimers()
  state.pin = undefined
  state.fetch = undefined
  if (dir) {
    rmSync(dir, { recursive: true, force: true })
    dir = ''
  }
})

function makePin(overrides: Partial<FakePin> = {}): FakePin {
  return {
    version: '1.0.0',
    url: 'https://downloads.invalid/antigravity.tar.gz',
    archiveSha512: '0'.repeat(128),
    archiveBytes: 100,
    format: 'tar.gz',
    executables: ['agy'],
    ...overrides
  }
}

function progressRecorder(entries: ProgressEntry[]) {
  return (
    percent: number,
    stage?: string,
    details?: { downloadedBytes?: number; totalBytes?: number }
  ): void => {
    entries.push({ percent, stage, ...details })
  }
}

/** Builds a real tar.gz holding an executable named `antigravity`, like Google's release archive. */
function buildArchiveFixture(root: string): { realPath: string; bytes: Buffer; sha512: string } {
  const targetDir = join(root, 'bin')
  const sourceDir = join(root, 'source')
  mkdirSync(targetDir)
  mkdirSync(sourceDir)
  const binaryPath = join(sourceDir, 'antigravity')
  writeFileSync(binaryPath, '#!/bin/sh\necho "1.0.0"\n')
  chmodSync(binaryPath, 0o755)
  const archivePath = join(root, 'fixture.tar.gz')
  execFileSync('tar', ['-czf', archivePath, '-C', sourceDir, 'antigravity'])
  const bytes = readFileSync(archivePath)
  const sha512 = createHash('sha512').update(bytes).digest('hex')
  return { realPath: join(targetDir, 'agy'), bytes, sha512 }
}

/** Streams `bytes` in chunks, then reports its Content-Length. */
function archiveResponse(bytes: Buffer, chunks: number): Response {
  const chunkSize = Math.max(1, Math.ceil(bytes.byteLength / chunks))
  let offset = 0
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close()
        return
      }
      const end = Math.min(bytes.byteLength, offset + chunkSize)
      controller.enqueue(new Uint8Array(bytes.subarray(offset, end)))
      offset = end
    }
  })
  return new Response(stream, {
    status: 200,
    headers: { 'content-length': String(bytes.byteLength) }
  })
}

function stalledResponse(
  init: RequestInit | undefined,
  onCancel?: () => void,
  firstChunk = new Uint8Array([1, 2, 3])
): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(firstChunk)
    },
    pull() {
      return new Promise<void>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true }
        )
      })
    }
  })
  const response = new Response(stream, {
    status: 200,
    headers: { 'content-length': '10' }
  })
  if (onCancel) {
    const body = response.body!
    const originalCancel = body.cancel.bind(body)
    body.cancel = async (reason?: unknown) => {
      onCancel()
      return originalCancel(reason).catch(() => undefined)
    }
  }
  return response
}

describe('updateAntigravityOwnCli', () => {
  it.skipIf(process.platform === 'win32')(
    'retries a stalled download, reports live byte progress and installs the verified archive',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const { realPath, bytes, sha512 } = buildArchiveFixture(dir)
      state.pin = makePin({ archiveSha512: sha512, archiveBytes: bytes.byteLength })
      let fetchCalls = 0
      let markFirstAttempt = (): void => {}
      const firstAttemptStarted = new Promise<void>((resolve) => {
        markFirstAttempt = resolve
      })
      state.fetch = async (_url, init) => {
        fetchCalls += 1
        if (fetchCalls === 1) {
          markFirstAttempt()
          return stalledResponse(init)
        }
        return archiveResponse(bytes, 8)
      }
      const entries: ProgressEntry[] = []
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const run = updateAntigravityOwnCli(realPath, progressRecorder(entries))

      await firstAttemptStarted
      await waitForProcess(20)
      await vi.advanceTimersByTimeAsync(60_000)
      await waitForProcess(20)
      await vi.advanceTimersByTimeAsync(2_000)
      const result = await Promise.race([
        run,
        waitForProcess(3_000).then(() => {
          throw new Error('Update did not settle after the retry started.')
        })
      ])

      expect(result).toEqual({ ok: true })
      expect(fetchCalls).toBe(2)
      expect(readFileSync(realPath, 'utf8')).toBe('#!/bin/sh\necho "1.0.0"\n')
      expect(
        entries.some(
          (entry) =>
            entry.stage === 'downloading' &&
            typeof entry.downloadedBytes === 'number' &&
            entry.downloadedBytes > 0 &&
            entry.downloadedBytes < bytes.byteLength &&
            entry.totalBytes === bytes.byteLength &&
            entry.percent > 8 &&
            entry.percent < 86
        )
      ).toBe(true)
      expect(
        entries.some(
          (entry) =>
            entry.stage === 'downloading' &&
            entry.downloadedBytes === bytes.byteLength &&
            entry.totalBytes === bytes.byteLength &&
            entry.percent === 86
        )
      ).toBe(true)
      expect(entries.some((entry) => entry.stage === 'verifying' && entry.percent === 88)).toBe(
        true
      )
      expect(entries.some((entry) => entry.stage === 'installing' && entry.percent === 96)).toBe(
        true
      )
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'installs a verified archive on the first attempt without retrying',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const { realPath, bytes, sha512 } = buildArchiveFixture(dir)
      state.pin = makePin({ archiveSha512: sha512, archiveBytes: bytes.byteLength })
      let fetchCalls = 0
      state.fetch = async () => {
        fetchCalls += 1
        return archiveResponse(bytes, 4)
      }
      const entries: ProgressEntry[] = []
      const result = await updateAntigravityOwnCli(realPath, progressRecorder(entries))

      expect(result).toEqual({ ok: true })
      expect(fetchCalls).toBe(1)
      expect(readFileSync(realPath, 'utf8')).toBe('#!/bin/sh\necho "1.0.0"\n')
      expect(entries.some((entry) => entry.stage === 'verifying')).toBe(true)
      expect(entries.some((entry) => entry.stage === 'installing')).toBe(true)
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'aborts a connection that never answers or honors abort, retries, then fails clearly',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const realPath = join(dir, 'agy')
      state.pin = makePin()
      let fetchCalls = 0
      const pending: ((response: Response) => void)[] = []
      state.fetch = () => {
        fetchCalls += 1
        return new Promise<Response>((resolve) => {
          pending.push(resolve)
        })
      }
      const entries: ProgressEntry[] = []
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      let settled = false
      const run = updateAntigravityOwnCli(realPath, progressRecorder(entries)).finally(() => {
        settled = true
      })

      await vi.waitFor(
        async () => {
          await waitForProcess(20)
          await vi.advanceTimersByTimeAsync(31_000)
          expect(settled).toBe(true)
        },
        { timeout: 10_000, interval: 5 }
      )
      const result = await run

      expect(result).toEqual({
        ok: false,
        output: expect.stringContaining('could not connect within 30 seconds')
      })
      expect(result && !result.ok ? result.output : '').toContain(
        'Check your network or proxy settings'
      )
      expect(fetchCalls).toBe(2)
      let lateCancels = 0
      for (const resolve of pending) {
        const response = new Response(new ReadableStream<Uint8Array>({ start() {} }), {
          status: 200
        })
        const body = response.body!
        const originalCancel = body.cancel.bind(body)
        body.cancel = async (reason?: unknown) => {
          lateCancels += 1
          return originalCancel(reason).catch(() => undefined)
        }
        resolve(response)
      }
      await waitForProcess(30)
      expect(lateCancels).toBe(2)
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'treats a half-closed body that ends early as retryable and reports the short read',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const realPath = join(dir, 'agy')
      state.pin = makePin()
      let fetchCalls = 0
      state.fetch = async () => {
        fetchCalls += 1
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(10))
            controller.close()
          }
        })
        return new Response(stream, {
          status: 200,
          headers: { 'content-length': '100' }
        })
      }
      const entries: ProgressEntry[] = []
      const result = await updateAntigravityOwnCli(realPath, progressRecorder(entries))

      expect(fetchCalls).toBe(2)
      expect(result).not.toBeNull()
      const output = result && !result.ok ? result.output : ''
      expect(output).toContain('ended early after 10 of 100 bytes')
      expect(output).not.toContain('SHA-512')
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'redacts proxy credentials from download errors',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const realPath = join(dir, 'agy')
      state.pin = makePin()
      let fetchCalls = 0
      state.fetch = async () => {
        fetchCalls += 1
        throw new Error(
          'fetch failed via http://user:secret-pass@proxy.local:8080 and http://user:p@ss@other.local:9000'
        )
      }

      const result = await updateAntigravityOwnCli(realPath, () => {})

      expect(fetchCalls).toBe(2)
      expect(result).not.toBeNull()
      const output = result && !result.ok ? result.output : ''
      expect(output).toContain('http://***@proxy.local:8080')
      expect(output).toContain('http://***@other.local:9000')
      expect(output).not.toContain('secret-pass')
      expect(output).not.toContain('p@ss')
      expect(output).not.toContain('ss@other.local')
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'stops a steady but endless download at the direct budget and does not retry it',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const realPath = join(dir, 'agy')
      state.pin = makePin({ archiveBytes: 0 })
      let fetchCalls = 0
      let pullCalls = 0
      state.fetch = async () => {
        fetchCalls += 1
        let timer: ReturnType<typeof setTimeout> | undefined
        let resolvePull: (() => void) | undefined
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            pullCalls += 1
            return new Promise<void>((resolve) => {
              resolvePull = resolve
              timer = setTimeout(() => {
                timer = undefined
                resolvePull = undefined
                controller.enqueue(new Uint8Array([1]))
                resolve()
              }, 10_000)
            })
          },
          cancel() {
            clearTimeout(timer)
            resolvePull?.()
          }
        })
        return new Response(stream, {
          status: 200,
          headers: { 'content-length': '1000' }
        })
      }
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      let settled = false
      const run = updateAntigravityOwnCli(realPath, () => {}).finally(() => {
        settled = true
      })

      for (let step = 0; step < 60 && !settled; step += 1) {
        const pullsBefore = pullCalls
        await waitForProcess(2)
        await vi.advanceTimersByTimeAsync(10_000)
        for (let wait = 0; wait < 500 && !settled && pullCalls === pullsBefore; wait += 1) {
          await waitForProcess(1)
        }
      }
      const result = await Promise.race([
        run,
        waitForProcess(3_000).then(() => {
          throw new Error('Endless download did not hit the direct budget.')
        })
      ])

      expect(settled).toBe(true)
      expect(fetchCalls).toBe(1)
      expect(result).toEqual({
        ok: false,
        output: expect.stringContaining('timed out after 8 minutes')
      })
    },
    20_000
  )

  it.skipIf(process.platform === 'win32')(
    'cancels the response body when a stalled download times out',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const realPath = join(dir, 'agy')
      state.pin = makePin()
      let cancelCalls = 0
      let fetchCalls = 0
      state.fetch = async (_url, init) => {
        fetchCalls += 1
        return stalledResponse(init, () => {
          cancelCalls += 1
        })
      }
      const progress: number[] = []
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      let settled = false
      const run = updateAntigravityOwnCli(realPath, (percent) => progress.push(percent)).finally(
        () => {
          settled = true
        }
      )

      await vi.waitFor(
        async () => {
          await waitForProcess(20)
          await vi.advanceTimersByTimeAsync(130_000)
          expect(settled).toBe(true)
        },
        { timeout: 10_000, interval: 5 }
      )
      const result = await run

      expect(fetchCalls).toBe(2)
      expect(result).toEqual({
        ok: false,
        output: expect.stringContaining('stopped receiving data for 60 seconds')
      })
      expect(cancelCalls).toBe(2)
      expect(progress).toContain(8)
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'does not accumulate writer error listeners during repeated backpressure',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const realPath = join(dir, 'agy')
      state.pin = makePin()
      const chunk = new Uint8Array(512 * 1024).fill(7)
      state.fetch = async () => {
        let sent = 0
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (sent >= 24) {
              controller.close()
              return
            }
            sent += 1
            controller.enqueue(chunk)
          }
        })
        return new Response(stream, {
          status: 200,
          headers: { 'content-length': String(24 * chunk.byteLength) }
        })
      }
      const warnings: string[] = []
      const onWarning = (warning: Error): void => {
        warnings.push(`${warning.name}: ${warning.message}`)
      }
      process.on('warning', onWarning)
      try {
        const result = await updateAntigravityOwnCli(realPath, () => {})
        expect(result).toEqual({
          ok: false,
          output: 'Antigravity CLI download failed SHA-512 integrity verification.'
        })
      } finally {
        process.off('warning', onWarning)
      }
      await waitForProcess(50)
      expect(warnings.filter((warning) => warning.includes('MaxListenersExceededWarning'))).toEqual(
        []
      )
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'retries a stream reset reported as terminated',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const realPath = join(dir, 'agy')
      state.pin = makePin()
      let fetchCalls = 0
      state.fetch = async () => {
        fetchCalls += 1
        throw new TypeError('terminated')
      }

      const result = await updateAntigravityOwnCli(realPath, () => {})

      expect(fetchCalls).toBe(2)
      expect(result).toEqual({
        ok: false,
        output: expect.stringContaining('terminated')
      })
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'does not hang when stream cancellation never resolves',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const realPath = join(dir, 'agy')
      state.pin = makePin()
      let fetchCalls = 0
      state.fetch = async () => {
        fetchCalls += 1
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array([1, 2, 3]))
          },
          pull() {
            return new Promise<void>(() => {})
          },
          cancel() {
            return new Promise<void>(() => {})
          }
        })
        return new Response(stream, {
          status: 200,
          headers: { 'content-length': '10' }
        })
      }
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      let settled = false
      const run = updateAntigravityOwnCli(realPath, () => {}).finally(() => {
        settled = true
      })

      await vi.waitFor(
        async () => {
          await waitForProcess(20)
          await vi.advanceTimersByTimeAsync(70_000)
          expect(settled).toBe(true)
        },
        { timeout: 10_000, interval: 5 }
      )
      const result = await run

      expect(fetchCalls).toBe(2)
      expect(result).toEqual({
        ok: false,
        output: expect.stringContaining('stopped receiving data for 60 seconds')
      })
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'does not start work when the shared deadline is already exhausted',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const realPath = join(dir, 'agy')
      state.pin = makePin()
      let fetchCalls = 0
      state.fetch = async () => {
        fetchCalls += 1
        return new Response('unexpected')
      }

      const result = await updateAntigravityOwnCli(realPath, () => {}, {
        deadlineMs: Date.now() - 1
      })

      expect(fetchCalls).toBe(0)
      expect(result).toEqual({
        ok: false,
        output: expect.stringContaining('timed out before finishing')
      })
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'resumes a partial download with a byte Range on retry and verifies the full digest',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const { realPath, bytes, sha512 } = buildArchiveFixture(dir)
      state.pin = makePin({ archiveSha512: sha512, archiveBytes: bytes.byteLength })
      const split = Math.floor(bytes.byteLength / 2)
      const requests: {
        range: string | null
        acceptEncoding: string | null
        ifRange: string | null
      }[] = []
      state.fetch = async (_url, init) => {
        const headers = new Headers(init?.headers)
        requests.push({
          range: headers.get('range'),
          acceptEncoding: headers.get('accept-encoding'),
          ifRange: headers.get('if-range')
        })
        if (requests.length === 1) {
          let sent = false
          const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
              if (!sent) {
                sent = true
                controller.enqueue(new Uint8Array(bytes.subarray(0, split)))
                return
              }
              controller.error(new TypeError('terminated'))
            }
          })
          return new Response(stream, {
            status: 200,
            headers: {
              'content-length': String(bytes.byteLength),
              etag: '"archive-v1"'
            }
          })
        }
        const remainder = bytes.subarray(split)
        return new Response(new Uint8Array(remainder), {
          status: 206,
          headers: {
            'content-length': String(remainder.byteLength),
            'content-range': `bytes ${split}-${bytes.byteLength - 1}/${bytes.byteLength}`,
            etag: '"archive-v1"'
          }
        })
      }
      const entries: ProgressEntry[] = []

      const result = await updateAntigravityOwnCli(realPath, progressRecorder(entries))

      expect(result).toEqual({ ok: true })
      expect(requests).toEqual([
        { range: null, acceptEncoding: 'identity', ifRange: null },
        { range: `bytes=${split}-`, acceptEncoding: 'identity', ifRange: '"archive-v1"' }
      ])
      const downloading = entries.filter((entry) => entry.stage === 'downloading')
      expect(
        downloading.some((entry) => entry.downloadedBytes === split && (entry.percent ?? 0) > 8)
      ).toBe(true)
      for (let index = 1; index < downloading.length; index += 1) {
        expect(downloading[index]!.downloadedBytes).toBeGreaterThanOrEqual(
          downloading[index - 1]!.downloadedBytes ?? 0
        )
        expect(downloading[index]!.percent).toBeGreaterThanOrEqual(
          downloading[index - 1]!.percent ?? 0
        )
      }
      expect(readFileSync(realPath, 'utf8')).toBe('#!/bin/sh\necho "1.0.0"\n')
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'reports total elapsed time instead of a short retry attempt timeout',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const archivePath = join(dir, 'agy.tar.gz')
      state.fetch = async (_url, init) => stalledResponse(init)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      const startedAt = Date.now() - 7 * 60_000
      const run = downloadAntigravityArchive(
        'https://downloads.invalid/antigravity.tar.gz',
        archivePath,
        100,
        60_000,
        () => {},
        { downloadStartedAt: startedAt }
      )
      await waitForProcess(20)
      await vi.advanceTimersByTimeAsync(60_000)
      const result = await run

      expect(result).toMatchObject({
        ok: false,
        retryable: true,
        output: expect.stringContaining('timed out after 8 minutes')
      })
      expect(result.ok ? '' : result.output).not.toContain('timed out after 1 minute')
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'caps download and retry at the shared deadline',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const realPath = join(dir, 'agy')
      state.pin = makePin({ archiveBytes: 0 })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      let fetchCalls = 0
      state.fetch = () => {
        fetchCalls += 1
        return new Promise<Response>(() => {})
      }
      let settled = false
      const run = updateAntigravityOwnCli(realPath, () => {}, {
        deadlineMs: Date.now() + 5_000
      }).finally(() => {
        settled = true
      })

      for (let wait = 0; wait < 100 && fetchCalls === 0; wait += 1) {
        await waitForProcess(10)
      }
      expect(fetchCalls).toBe(1)
      await vi.advanceTimersByTimeAsync(6_000)
      const result = await run

      expect(settled).toBe(true)
      expect(fetchCalls).toBe(1)
      expect(result).toEqual({
        ok: false,
        output: expect.stringContaining('timed out after 5 seconds')
      })
    },
    15_000
  )
})
