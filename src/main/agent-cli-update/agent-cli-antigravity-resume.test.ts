import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

describe('Antigravity download resume recovery', () => {
  it.skipIf(process.platform === 'win32')(
    'resets the partial archive and restarts from zero when a resume request gets HTTP 416',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const { realPath, bytes, sha512 } = buildArchiveFixture(dir)
      state.pin = makePin({ archiveSha512: sha512, archiveBytes: bytes.byteLength })
      const split = Math.floor(bytes.byteLength / 2)
      const requests: { range: string | null }[] = []
      state.fetch = async (_url, init) => {
        const headers = new Headers(init?.headers)
        requests.push({ range: headers.get('range') })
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
            headers: { 'content-length': String(bytes.byteLength) }
          })
        }
        if (requests.length === 2) {
          return new Response(null, { status: 416 })
        }
        return new Response(new Uint8Array(bytes), {
          status: 200,
          headers: { 'content-length': String(bytes.byteLength) }
        })
      }

      const result = await updateAntigravityOwnCli(realPath, () => {})

      expect(result).toEqual({ ok: true })
      expect(requests).toEqual([{ range: null }, { range: `bytes=${split}-` }, { range: null }])
      expect(readFileSync(realPath, 'utf8')).toBe('#!/bin/sh\necho "1.0.0"\n')
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'rejects a 206 subrange that does not reach Content-Range total and resumes the remainder',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const { realPath, bytes, sha512 } = buildArchiveFixture(dir)
      state.pin = makePin({ archiveSha512: sha512, archiveBytes: bytes.byteLength })
      const split = Math.floor(bytes.byteLength / 2)
      const requests: { range: string | null }[] = []
      state.fetch = async (_url, init) => {
        const headers = new Headers(init?.headers)
        requests.push({ range: headers.get('range') })
        if (requests.length === 1) {
          return new Response(new Uint8Array(bytes.subarray(0, split)), {
            status: 206,
            headers: {
              'content-length': String(split),
              'content-range': `bytes 0-${split - 1}/${bytes.byteLength}`
            }
          })
        }
        const remainder = bytes.subarray(split)
        return new Response(new Uint8Array(remainder), {
          status: 206,
          headers: {
            'content-length': String(remainder.byteLength),
            'content-range': `bytes ${split}-${bytes.byteLength - 1}/${bytes.byteLength}`
          }
        })
      }
      const entries: ProgressEntry[] = []

      const result = await updateAntigravityOwnCli(realPath, progressRecorder(entries))

      expect(result).toEqual({ ok: true })
      expect(requests).toEqual([{ range: null }, { range: `bytes=${split}-` }])
      const downloading = entries.filter((entry) => entry.stage === 'downloading')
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
    'sends Last-Modified as If-Range and restarts cleanly when the server returns HTTP 200',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-'))
      const { realPath, bytes, sha512 } = buildArchiveFixture(dir)
      state.pin = makePin({ archiveSha512: sha512, archiveBytes: bytes.byteLength })
      const split = Math.floor(bytes.byteLength / 2)
      const lastModified = 'Wed, 01 Jan 2025 00:00:00 GMT'
      const requests: { range: string | null; ifRange: string | null }[] = []
      state.fetch = async (_url, init) => {
        const headers = new Headers(init?.headers)
        requests.push({ range: headers.get('range'), ifRange: headers.get('if-range') })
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
              'last-modified': lastModified
            }
          })
        }
        return new Response(new Uint8Array(bytes), {
          status: 200,
          headers: {
            'content-length': String(bytes.byteLength),
            'last-modified': 'Thu, 02 Jan 2025 00:00:00 GMT'
          }
        })
      }

      const result = await updateAntigravityOwnCli(realPath, () => {})

      expect(result).toEqual({ ok: true })
      expect(requests).toEqual([
        { range: null, ifRange: null },
        { range: `bytes=${split}-`, ifRange: lastModified }
      ])
      expect(readFileSync(realPath, 'utf8')).toBe('#!/bin/sh\necho "1.0.0"\n')
    },
    15_000
  )
})
