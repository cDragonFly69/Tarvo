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

const state = vi.hoisted(() => ({
  pin: undefined as FakePin | undefined,
  archiveBytes: undefined as Buffer | undefined,
  processCalls: 0,
  processTimeoutMs: 0
}))

vi.mock('@tavro/process-host', () => ({
  runProcess: (spec: { timeoutMs?: number }) => {
    state.processCalls += 1
    state.processTimeoutMs = spec.timeoutMs ?? 0
    return new Promise(() => {})
  }
}))

vi.mock('../network/http-client', () => ({
  fetchMainHttpClientProxied: async () => {
    const bytes = state.archiveBytes!
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: { 'content-length': String(bytes.byteLength) }
    })
  }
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
  state.archiveBytes = undefined
  state.processCalls = 0
  state.processTimeoutMs = 0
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

describe('updateAntigravityOwnCli shared deadline', () => {
  it.skipIf(process.platform === 'win32')(
    'caps the extraction step timeout at the remaining shared budget',
    async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-antigravity-deadline-'))
      const { realPath, bytes, sha512 } = buildArchiveFixture(dir)
      state.archiveBytes = bytes
      state.pin = {
        version: '1.0.0',
        url: 'https://downloads.invalid/antigravity.tar.gz',
        archiveSha512: sha512,
        archiveBytes: bytes.byteLength,
        format: 'tar.gz',
        executables: ['agy']
      }
      const run = updateAntigravityOwnCli(realPath, () => {}, {
        deadlineMs: Date.now() + 5_000
      })

      for (let wait = 0; wait < 200 && state.processCalls === 0; wait += 1) {
        await waitForProcess(10)
      }
      expect(state.processCalls).toBe(1)
      expect(state.processTimeoutMs).toBeGreaterThan(0)
      expect(state.processTimeoutMs).toBeLessThanOrEqual(5_000)
      await vi.advanceTimersByTimeAsync(6_000)
      const result = await run

      expect(result).toEqual({
        ok: false,
        output: expect.stringContaining('Antigravity archive extraction timed out')
      })
    },
    15_000
  )
})
