import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as waitForProcess } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  network: undefined as
    | {
        protectionActive: boolean
        capturePolicySupportedSync: () => boolean
        start: () => Promise<void>
        withExecutorDownload: <T>(
          onDownload: () => void,
          run: (endpoint: string) => Promise<T>
        ) => Promise<T>
      }
    | undefined
}))

vi.mock('../network/managed/network-desktop', () => ({
  getManagedNetworkIfConfigured: () => state.network
}))

import { runAgentCliUpdater } from './agent-cli-updater-process'

let dir = ''
afterEach(() => {
  vi.useRealTimers()
  state.network = undefined
  if (dir) {
    rmSync(dir, { recursive: true, force: true })
    dir = ''
  }
})

function writeUpdater(body: string): string {
  dir = mkdtempSync(join(tmpdir(), 'agent-cli-updater-process-'))
  const program = join(dir, 'updater')
  writeFileSync(program, ['#!/bin/sh', body].join('\n'))
  chmodSync(program, 0o755)
  return program
}

describe('runAgentCliUpdater', () => {
  it.skipIf(process.platform === 'win32')(
    'gives the updater no stdin pipe, cleans relay env and preserves proxy aliases',
    async () => {
      const program = writeUpdater(
        [
          'if [ -p /dev/stdin ]; then echo "stdin=pipe"; exit 0; fi',
          'echo "stdin=not-pipe"',
          'printf "HTTP_PROXY=%s\\n" "${HTTP_PROXY-unset}"',
          'printf "https_proxy=%s\\n" "${https_proxy-unset}"',
          'printf "ALL_PROXY=%s\\n" "${ALL_PROXY-unset}"',
          'printf "NO_PROXY=%s\\n" "${NO_PROXY-unset}"',
          'printf "ANTHROPIC_BASE_URL=%s\\n" "${ANTHROPIC_BASE_URL-unset}"',
          'printf "DISABLE_AUTOUPDATER=%s\\n" "${DISABLE_AUTOUPDATER-unset}"',
          'printf "CLAUDE_CODE_HTTPS_PROXY=%s\\n" "${CLAUDE_CODE_HTTPS_PROXY-unset}"',
          'printf "KEEP_ME=%s\\n" "${KEEP_ME-unset}"'
        ].join('\n')
      )

      const result = await runAgentCliUpdater({
        program,
        args: ['update'],
        cwd: dir,
        env: {
          PATH: process.env.PATH ?? '',
          HTTP_PROXY: 'http://proxy.local:8080',
          https_proxy: 'http://lower.local:8081',
          ALL_PROXY: 'http://all.local:8082',
          NO_PROXY: 'registry.npmjs.org',
          ANTHROPIC_BASE_URL: 'https://relay.invalid',
          DISABLE_AUTOUPDATER: '1',
          CLAUDE_CODE_HTTPS_PROXY: 'http://stale.invalid:9',
          KEEP_ME: 'yes'
        }
      })

      expect(result.code).toBe(0)
      expect(result.stoppedBecause).toBeNull()
      expect(result.stdout).toBe(
        [
          'stdin=not-pipe',
          'HTTP_PROXY=http://proxy.local:8080',
          'https_proxy=http://lower.local:8081',
          'ALL_PROXY=http://all.local:8082',
          'NO_PROXY=registry.npmjs.org',
          'ANTHROPIC_BASE_URL=unset',
          'DISABLE_AUTOUPDATER=unset',
          'CLAUDE_CODE_HTTPS_PROXY=http://stale.invalid:9',
          'KEEP_ME=yes',
          ''
        ].join('\n')
      )
    }
  )

  it.skipIf(process.platform === 'win32')(
    'treats carrier CR progress from stderr as activity and reports split percentages',
    async () => {
      const program = writeUpdater(
        [
          'printf "Downloading 4" >&2',
          'sleep 0.1',
          'printf "8%%\\r" >&2',
          'sleep 0.1',
          'printf "\\rDownloading 6" >&2',
          'sleep 0.1',
          'printf "1%%" >&2',
          'sleep 0.1'
        ].join('\n')
      )
      const progress: number[] = []

      const result = await runAgentCliUpdater({
        program,
        args: ['update'],
        cwd: dir,
        env: { PATH: process.env.PATH ?? '' },
        onProgress: (percent) => progress.push(percent)
      })

      expect(result.code).toBe(0)
      expect(result.stoppedBecause).toBeNull()
      expect(progress).toContain(48)
      expect(progress).toContain(61)
    }
  )

  it.skipIf(process.platform === 'win32')(
    'routes a silent updater through the managed listener during capture-only mode and heartbeats progress',
    async () => {
      const endpoint = 'http://127.0.0.1:59999'
      let startCalls = 0
      let downloadCalls = 0
      state.network = {
        protectionActive: false,
        capturePolicySupportedSync: () => true,
        start: async () => {
          startCalls += 1
        },
        withExecutorDownload: async <T>(
          onDownload: () => void,
          run: (url: string) => Promise<T>
        ): Promise<T> => {
          downloadCalls += 1
          const timer = setInterval(onDownload, 50)
          try {
            return await run(endpoint)
          } finally {
            clearInterval(timer)
          }
        }
      }
      const program = writeUpdater(
        [
          'printf "HTTPS_PROXY=%s\\n" "${HTTPS_PROXY-}"',
          'printf "https_proxy=%s\\n" "${https_proxy-}"',
          'printf "ALL_PROXY=%s\\n" "${ALL_PROXY-}"',
          'printf "NO_PROXY=%s\\n" "${NO_PROXY-}"',
          'printf "CLAUDE_CODE_HTTPS_PROXY=%s\\n" "${CLAUDE_CODE_HTTPS_PROXY-}"',
          'printf "ANTHROPIC_BASE_URL=%s\\n" "${ANTHROPIC_BASE_URL-}"',
          'while [ ! -f "$STOP_FILE" ]; do sleep 0.03; done'
        ].join('\n')
      )
      const stopFile = join(dir, 'stop')
      const progress: number[] = []
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      let settled = false
      const run = runAgentCliUpdater({
        program,
        args: ['update'],
        cwd: dir,
        env: {
          PATH: process.env.PATH ?? '',
          ANTHROPIC_BASE_URL: 'https://relay.invalid',
          STOP_FILE: stopFile
        },
        onProgress: (percent) => progress.push(percent)
      }).finally(() => {
        settled = true
      })

      // Advance past the 3 minute idle limit while the updater prints nothing.
      for (let step = 0; step < 100; step += 1) {
        await waitForProcess(20)
        await vi.advanceTimersByTimeAsync(2_000)
      }
      expect(settled).toBe(false)
      expect(Math.max(...progress)).toBeGreaterThan(10)
      writeFileSync(stopFile, 'stop')
      for (let wait = 0; wait < 100 && !settled; wait += 1) {
        await waitForProcess(20)
      }
      expect(settled).toBe(true)
      const result = await run

      expect(startCalls).toBe(1)
      expect(downloadCalls).toBe(1)
      expect(result.code).toBe(0)
      expect(result.stoppedBecause).toBeNull()
      expect(result.stdout).toBe(
        [
          `HTTPS_PROXY=${endpoint}`,
          `https_proxy=${endpoint}`,
          `ALL_PROXY=${endpoint}`,
          'NO_PROXY=localhost,127.0.0.1,::1',
          `CLAUDE_CODE_HTTPS_PROXY=${endpoint}`,
          'ANTHROPIC_BASE_URL=',
          ''
        ].join('\n')
      )
      expect(progress[0]).toBe(10)
    },
    20_000
  )

  it.skipIf(process.platform === 'win32')(
    'keeps a silent updater alive past the idle limit when stderr prints CR progress',
    async () => {
      const program = writeUpdater(
        [
          'while [ ! -f "$STOP_FILE" ]; do',
          '  printf "\\rDownloading 12%%" >&2',
          '  sleep 0.03',
          'done'
        ].join('\n')
      )
      const stopFile = join(dir, 'stop-pending')
      const progress: number[] = []
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      let settled = false
      const run = runAgentCliUpdater({
        program,
        args: ['update'],
        cwd: dir,
        env: { PATH: process.env.PATH ?? '', STOP_FILE: stopFile },
        onProgress: (percent) => progress.push(percent)
      }).finally(() => {
        settled = true
      })

      for (let step = 0; step < 100; step += 1) {
        await waitForProcess(20)
        await vi.advanceTimersByTimeAsync(2_000)
      }
      expect(settled).toBe(false)
      writeFileSync(stopFile, 'stop')
      for (let wait = 0; wait < 100 && !settled; wait += 1) {
        await waitForProcess(20)
      }
      expect(settled).toBe(true)
      const result = await run

      expect(result.code).toBe(0)
      expect(result.stoppedBecause).toBeNull()
      expect(progress).toContain(12)
    },
    20_000
  )
})
