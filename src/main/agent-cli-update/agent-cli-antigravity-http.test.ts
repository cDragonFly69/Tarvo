import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setMainHttpClient } from '../network/http-client'

type FakePin = {
  version: string
  url: string
  archiveSha512: string
  archiveBytes: number
  format: 'tar.gz'
  executables: string[]
}

const state = vi.hoisted(() => ({
  pin: undefined as FakePin | undefined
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

const PROXY_ENV_KEYS = [
  'HTTP_PROXY',
  'http_proxy',
  'HTTPS_PROXY',
  'https_proxy',
  'ALL_PROXY',
  'all_proxy',
  'NO_PROXY',
  'no_proxy'
]
const originalProxyEnv = Object.fromEntries(PROXY_ENV_KEYS.map((key) => [key, process.env[key]]))

function clearProxyEnv(): void {
  for (const key of PROXY_ENV_KEYS) {
    delete process.env[key]
  }
}

let dir = ''
afterEach(() => {
  state.pin = undefined
  setMainHttpClient(null)
  clearProxyEnv()
  for (const [key, value] of Object.entries(originalProxyEnv)) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
  if (dir) {
    rmSync(dir, { recursive: true, force: true })
    dir = ''
  }
})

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

describe('updateAntigravityOwnCli over real HTTP', () => {
  it.skipIf(process.platform === 'win32')(
    'retries a response truncated before Content-Length and installs the second response',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-http-'))
      const { realPath, bytes, sha512 } = buildArchiveFixture(dir)
      clearProxyEnv()
      setMainHttpClient(null)
      let requests = 0
      const server = createServer((_request, response) => {
        requests += 1
        if (requests === 1) {
          response.writeHead(200, {
            'content-length': String(bytes.byteLength),
            'content-type': 'application/gzip'
          })
          response.write(bytes.subarray(0, 3), () => {
            response.socket?.destroy()
          })
          return
        }
        response.writeHead(200, {
          'content-length': String(bytes.byteLength),
          'content-type': 'application/gzip'
        })
        response.end(bytes)
      })
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('Test server did not bind to a port.')
      }
      state.pin = {
        version: '1.0.0',
        url: `http://127.0.0.1:${address.port}/agy.tar.gz`,
        archiveSha512: sha512,
        archiveBytes: bytes.byteLength,
        format: 'tar.gz',
        executables: ['agy']
      }
      try {
        const result = await updateAntigravityOwnCli(realPath, () => {})

        expect(result).toEqual({ ok: true })
        expect(requests).toBe(2)
        expect(readFileSync(realPath, 'utf8')).toBe('#!/bin/sh\necho "1.0.0"\n')
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()))
      }
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'downloads through an HTTP proxy across a cross-domain redirect',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-http-'))
      const { realPath, bytes, sha512 } = buildArchiveFixture(dir)
      clearProxyEnv()
      setMainHttpClient(null)
      const proxied: string[] = []
      const proxy = createServer((request, response) => {
        proxied.push(request.url ?? '')
        if (request.url === 'http://antigravity.test/archive.tar.gz') {
          response.writeHead(302, {
            location: 'http://cdn.antigravity.test/final.tar.gz'
          })
          response.end()
          return
        }
        if (request.url === 'http://cdn.antigravity.test/final.tar.gz') {
          response.writeHead(200, {
            'content-length': String(bytes.byteLength),
            'content-type': 'application/gzip'
          })
          response.end(bytes)
          return
        }
        response.writeHead(502)
        response.end()
      })
      await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
      const address = proxy.address()
      if (!address || typeof address === 'string') {
        throw new Error('Test proxy did not bind to a port.')
      }
      process.env.HTTP_PROXY = `http://127.0.0.1:${address.port}`
      state.pin = {
        version: '1.0.0',
        url: 'http://antigravity.test/archive.tar.gz',
        archiveSha512: sha512,
        archiveBytes: bytes.byteLength,
        format: 'tar.gz',
        executables: ['agy']
      }
      try {
        const result = await updateAntigravityOwnCli(realPath, () => {})

        expect(result).toEqual({ ok: true })
        expect(proxied).toEqual([
          'http://antigravity.test/archive.tar.gz',
          'http://cdn.antigravity.test/final.tar.gz'
        ])
        expect(readFileSync(realPath, 'utf8')).toBe('#!/bin/sh\necho "1.0.0"\n')
      } finally {
        await new Promise<void>((resolve) => proxy.close(() => resolve()))
      }
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'resumes a connection dropped mid-archive with an HTTP Range request',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-http-'))
      const { realPath, bytes, sha512 } = buildArchiveFixture(dir)
      clearProxyEnv()
      setMainHttpClient(null)
      const split = Math.floor(bytes.byteLength / 2)
      const ranges: (string | undefined)[] = []
      let requests = 0
      const server = createServer((request, response) => {
        requests += 1
        ranges.push(request.headers.range)
        if (requests === 1) {
          response.writeHead(200, {
            'content-length': String(bytes.byteLength),
            'content-type': 'application/gzip'
          })
          response.write(bytes.subarray(0, split), () => {
            // Let the receiver observe at least one chunk before the connection drops.
            setTimeout(() => response.socket?.destroy(), 100)
          })
          return
        }
        const start = Number(/^bytes=(\d+)-$/.exec(request.headers.range ?? '')?.[1])
        if (!Number.isInteger(start) || start <= 0 || start >= bytes.byteLength) {
          response.writeHead(400)
          response.end()
          return
        }
        const remainder = bytes.subarray(start)
        response.writeHead(206, {
          'content-length': String(remainder.byteLength),
          'content-range': `bytes ${start}-${bytes.byteLength - 1}/${bytes.byteLength}`,
          'content-type': 'application/gzip'
        })
        response.end(remainder)
      })
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('Test server did not bind to a port.')
      }
      state.pin = {
        version: '1.0.0',
        url: `http://127.0.0.1:${address.port}/agy.tar.gz`,
        archiveSha512: sha512,
        archiveBytes: bytes.byteLength,
        format: 'tar.gz',
        executables: ['agy']
      }
      try {
        const result = await updateAntigravityOwnCli(realPath, () => {})

        expect(result).toEqual({ ok: true })
        expect(requests).toBe(2)
        expect(ranges[0]).toBeUndefined()
        expect(ranges[1]).toMatch(/^bytes=[1-9]\d*-$/)
        expect(readFileSync(realPath, 'utf8')).toBe('#!/bin/sh\necho "1.0.0"\n')
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()))
      }
    },
    15_000
  )
})
