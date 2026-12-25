import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as waitForProcess } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'

type FakePolicy =
  | { kind: 'none' }
  | { kind: 'http'; proxyUrl: string; bypassRules: string }
  | { kind: 'unsupported'; reason: string }

type FakeNetwork = {
  protectionActive: boolean
  strictRoutingActive: boolean
  captureRoutingSupported: () => Promise<boolean>
  captureUpstreamPolicies: () => Promise<{ http: FakePolicy; https: FakePolicy }>
  ownsEndpoint: (value: string) => boolean
  start: () => Promise<void>
  withExecutorDownload: <T>(
    onDownload: () => void,
    run: (endpoint: string) => Promise<T>
  ) => Promise<T>
}

const NO_POLICY = { http: { kind: 'none' as const }, https: { kind: 'none' as const } }

const state = vi.hoisted(() => ({
  network: undefined as FakeNetwork | undefined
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

function fakeNetwork(overrides: Partial<FakeNetwork> = {}): FakeNetwork {
  return {
    protectionActive: false,
    strictRoutingActive: overrides.protectionActive ?? false,
    captureRoutingSupported: async () => true,
    captureUpstreamPolicies: async () => NO_POLICY,
    ownsEndpoint: () => false,
    start: async () => {},
    withExecutorDownload: async <T>(
      _onDownload: () => void,
      run: (endpoint: string) => Promise<T>
    ) => run('http://127.0.0.1:59999'),
    ...overrides
  }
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
      state.network = fakeNetwork({
        captureUpstreamPolicies: async () => ({
          http: {
            kind: 'http',
            proxyUrl: 'http://main-policy.invalid:8080',
            bypassRules: ''
          },
          https: {
            kind: 'http',
            proxyUrl: 'http://main-policy.invalid:8080',
            bypassRules: ''
          }
        }),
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
      })
      const program = writeUpdater(
        [
          'printf "HTTPS_PROXY=%s\\n" "${HTTPS_PROXY-}"',
          'printf "https_proxy=%s\\n" "${https_proxy-}"',
          'printf "ALL_PROXY=%s\\n" "${ALL_PROXY-}"',
          'printf "NO_PROXY=%s\\n" "${NO_PROXY-}"',
          'printf "CLAUDE_CODE_HTTPS_PROXY=%s\\n" "${CLAUDE_CODE_HTTPS_PROXY-}"',
          'printf "CLAUDE_CODE_HTTP_PROXY=%s\\n" "${CLAUDE_CODE_HTTP_PROXY-}"',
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
          HTTPS_PROXY: 'http://main-policy.invalid:8080',
          claude_code_https_proxy: 'http://main-policy.invalid:8080',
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
          `CLAUDE_CODE_HTTP_PROXY=${endpoint}`,
          'ANTHROPIC_BASE_URL=',
          ''
        ].join('\n')
      )
      expect(progress[0]).toBe(10)
    },
    20_000
  )

  it.skipIf(process.platform === 'win32')(
    'keeps the original proxy environment when capture routing is unsupported',
    async () => {
      let startCalls = 0
      let downloadCalls = 0
      state.network = fakeNetwork({
        captureRoutingSupported: async () => false,
        start: async () => {
          startCalls += 1
        },
        withExecutorDownload: async <T>(
          _onDownload: () => void,
          run: (url: string) => Promise<T>
        ) => {
          downloadCalls += 1
          return run('http://127.0.0.1:59999')
        }
      })
      const program = writeUpdater(
        [
          'printf "HTTPS_PROXY=%s\\n" "${HTTPS_PROXY-}"',
          'printf "claude_code_https_proxy=%s\\n" "${claude_code_https_proxy-}"'
        ].join('\n')
      )

      const result = await runAgentCliUpdater({
        program,
        args: ['update'],
        cwd: dir,
        env: {
          PATH: process.env.PATH ?? '',
          HTTPS_PROXY: 'http://child-only.invalid:9000',
          claude_code_https_proxy: 'http://child-claude.invalid:9001'
        }
      })

      expect(startCalls).toBe(1)
      expect(downloadCalls).toBe(0)
      expect(result.code).toBe(0)
      expect(result.stdout).toBe(
        [
          'HTTPS_PROXY=http://child-only.invalid:9000',
          'claude_code_https_proxy=http://child-claude.invalid:9001',
          ''
        ].join('\n')
      )
    }
  )

  it.skipIf(process.platform === 'win32')(
    'keeps the original proxy environment when a child-only proxy is outside the capture policy',
    async () => {
      let downloadCalls = 0
      state.network = fakeNetwork({
        captureUpstreamPolicies: async () => ({
          http: { kind: 'http', proxyUrl: 'http://main-policy.invalid:8080', bypassRules: '' },
          https: { kind: 'http', proxyUrl: 'http://main-policy.invalid:8080', bypassRules: '' }
        }),
        withExecutorDownload: async <T>(
          _onDownload: () => void,
          run: (url: string) => Promise<T>
        ) => {
          downloadCalls += 1
          return run('http://127.0.0.1:59999')
        }
      })
      const program = writeUpdater(
        [
          'printf "HTTPS_PROXY=%s\\n" "${HTTPS_PROXY-}"',
          'printf "CLAUDE_CODE_HTTP_PROXY=%s\\n" "${CLAUDE_CODE_HTTP_PROXY-}"'
        ].join('\n')
      )

      const result = await runAgentCliUpdater({
        program,
        args: ['update'],
        cwd: dir,
        env: {
          PATH: process.env.PATH ?? '',
          HTTPS_PROXY: 'http://child-only.invalid:9000',
          CLAUDE_CODE_HTTP_PROXY: 'http://child-http.invalid:9002'
        }
      })

      expect(downloadCalls).toBe(0)
      expect(result.code).toBe(0)
      expect(result.stdout).toBe(
        [
          'HTTPS_PROXY=http://child-only.invalid:9000',
          'CLAUDE_CODE_HTTP_PROXY=http://child-http.invalid:9002',
          ''
        ].join('\n')
      )
    }
  )

  it.skipIf(process.platform === 'win32')(
    'recognizes a managed capture proxy in the updater env as covered',
    async () => {
      const endpoint = 'http://127.0.0.1:59999'
      let downloadCalls = 0
      state.network = fakeNetwork({
        ownsEndpoint: (value) => value.includes('127.0.0.1:43111'),
        withExecutorDownload: async <T>(
          _onDownload: () => void,
          run: (url: string) => Promise<T>
        ) => {
          downloadCalls += 1
          return run(endpoint)
        }
      })
      const program = writeUpdater('printf "HTTPS_PROXY=%s\\n" "${HTTPS_PROXY-}"')

      const result = await runAgentCliUpdater({
        program,
        args: ['update'],
        cwd: dir,
        env: {
          PATH: process.env.PATH ?? '',
          HTTPS_PROXY: 'http://tavro-claude:secret@127.0.0.1:43111'
        }
      })

      expect(downloadCalls).toBe(1)
      expect(result.code).toBe(0)
      expect(result.stdout).toBe(`HTTPS_PROXY=${endpoint}\n`)
    }
  )

  it.skipIf(process.platform === 'win32')(
    'falls back to the original environment when the temporary listener fails',
    async () => {
      let startCalls = 0
      let downloadCalls = 0
      state.network = fakeNetwork({
        start: async () => {
          startCalls += 1
        },
        withExecutorDownload: async <T>(
          _onDownload: () => void,
          _run: (url: string) => Promise<T>
        ) => {
          downloadCalls += 1
          throw new Error('listen EADDRINUSE')
        }
      })
      const program = writeUpdater(
        [
          'printf "HTTPS_PROXY=%s\\n" "${HTTPS_PROXY-}"',
          'printf "KEEP_ME=%s\\n" "${KEEP_ME-}"'
        ].join('\n')
      )

      const result = await runAgentCliUpdater({
        program,
        args: ['update'],
        cwd: dir,
        env: { PATH: process.env.PATH ?? '', KEEP_ME: 'yes' }
      })

      expect(startCalls).toBe(1)
      expect(downloadCalls).toBe(1)
      expect(result.code).toBe(0)
      expect(result.stdout).toBe('HTTPS_PROXY=\nKEEP_ME=yes\n')
    }
  )

  it.skipIf(process.platform === 'win32')(
    'stays fail-closed when the temporary listener fails under strict protection',
    async () => {
      state.network = fakeNetwork({
        protectionActive: true,
        withExecutorDownload: async <T>(
          _onDownload: () => void,
          _run: (url: string) => Promise<T>
        ) => {
          throw new Error('listen EADDRINUSE')
        }
      })
      const program = writeUpdater('touch "$MARKER"')
      const marker = join(dir, 'marker')

      await expect(
        runAgentCliUpdater({
          program,
          args: ['update'],
          cwd: dir,
          env: { PATH: process.env.PATH ?? '', MARKER: marker }
        })
      ).rejects.toThrow('listen EADDRINUSE')
      expect(existsSync(marker)).toBe(false)
    }
  )

  it.skipIf(process.platform === 'win32')(
    'does not split a percentage across stdout and stderr',
    async () => {
      const program = writeUpdater(
        ['printf "stdout 4"', 'sleep 0.1', 'printf "8%%" >&2', 'sleep 0.1'].join('\n')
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
      expect(progress).not.toContain(48)
    }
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

  it.skipIf(process.platform === 'win32')(
    'stops a run at the caller-provided total budget',
    async () => {
      const program = writeUpdater('sleep 100000')
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      let settled = false
      const run = runAgentCliUpdater({
        program,
        args: ['update'],
        cwd: dir,
        env: { PATH: process.env.PATH ?? '' },
        deadlineMs: Date.now() + 60_000
      }).finally(() => {
        settled = true
      })

      await vi.waitFor(
        async () => {
          await waitForProcess(25)
          await vi.advanceTimersByTimeAsync(5_000)
          expect(settled).toBe(true)
        },
        { timeout: 10_000, interval: 5 }
      )
      const result = await run

      expect(result.timedOut).toBe(true)
      expect(result.stoppedBecause).toBe(
        'Stopped after 1 minute without finishing. Check your network or proxy settings, then try again or run the update command in a terminal.'
      )
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'caps managed proxy preparation at the shared deadline without spawning the updater',
    async () => {
      const program = writeUpdater('touch "$MARKER"')
      const marker = join(dir, 'marker')
      let downloadCalls = 0
      state.network = fakeNetwork({
        start: () => new Promise<void>(() => {}),
        withExecutorDownload: async <T>(
          _onDownload: () => void,
          run: (endpoint: string) => Promise<T>
        ) => {
          downloadCalls += 1
          return run('http://127.0.0.1:59999')
        }
      })
      const startedAt = Date.now()

      const result = await runAgentCliUpdater({
        program,
        args: ['update'],
        cwd: dir,
        env: { PATH: process.env.PATH ?? '', MARKER: marker },
        deadlineMs: Date.now() + 80
      })

      expect(Date.now() - startedAt).toBeLessThan(2_000)
      expect(result.timedOut).toBe(true)
      expect(result.stoppedBecause).toContain('without finishing')
      expect(downloadCalls).toBe(0)
      expect(existsSync(marker)).toBe(false)
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'caps a hanging managed proxy download wrapper at the shared deadline',
    async () => {
      const program = writeUpdater('touch "$MARKER"')
      const marker = join(dir, 'marker')
      let downloadCalls = 0
      state.network = fakeNetwork({
        withExecutorDownload: async <T>(
          _onDownload: () => void,
          _run: (endpoint: string) => Promise<T>
        ): Promise<T> => {
          downloadCalls += 1
          return new Promise<T>(() => {})
        }
      })
      const startedAt = Date.now()

      const result = await runAgentCliUpdater({
        program,
        args: ['update'],
        cwd: dir,
        env: { PATH: process.env.PATH ?? '', MARKER: marker },
        deadlineMs: Date.now() + 80
      })

      expect(Date.now() - startedAt).toBeLessThan(2_000)
      expect(result.timedOut).toBe(true)
      expect(result.stoppedBecause).toContain('without finishing')
      expect(downloadCalls).toBe(1)
      expect(existsSync(marker)).toBe(false)
    },
    15_000
  )

  it.skipIf(process.platform === 'win32')(
    'stays fail-closed when strictRoutingActive is enabled without restart (protectionActive=false)',
    async () => {
      const program = writeUpdater('touch "$MARKER"')
      const marker = join(dir, 'marker')
      state.network = fakeNetwork({
        protectionActive: false,
        strictRoutingActive: true,
        withExecutorDownload: async () => {
          throw new Error('locked proxy offline')
        }
      })

      await expect(
        runAgentCliUpdater({
          program,
          args: ['update'],
          cwd: dir,
          env: { PATH: process.env.PATH ?? '', MARKER: marker }
        })
      ).rejects.toThrow('locked proxy offline')
      expect(existsSync(marker)).toBe(false)
    },
    15_000
  )
})
