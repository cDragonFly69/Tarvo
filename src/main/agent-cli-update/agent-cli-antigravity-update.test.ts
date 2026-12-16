import { mkdtempSync, rmSync } from 'node:fs'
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

const state = vi.hoisted(() => ({
  pin: undefined as FakePin | undefined,
  fetch: undefined as FakeFetch | undefined
}))

vi.mock('../network/http-client', () => ({
  getMainHttpClient: () => ({
    fetch: (url: string, init?: RequestInit) => state.fetch!(url, init)
  })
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

describe('updateAntigravityOwnCli', () => {
  it.skipIf(process.platform === 'win32')(
    'cancels the response body when a stalled download times out',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const realPath = join(dir, 'agy')
      state.pin = makePin()
      let cancelCalls = 0
      state.fetch = async (_url, init) => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array([1, 2, 3]))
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
        const body = response.body!
        const originalCancel = body.cancel.bind(body)
        body.cancel = async (reason?: unknown) => {
          cancelCalls += 1
          return originalCancel(reason).catch(() => undefined)
        }
        return response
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

      expect(result).toBeNull()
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
})
