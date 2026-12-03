import { expect, it } from 'vitest'
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ProcessResult, ProcessSpec } from '@tavro/process-host/process-spec'
import { fetchAntigravityRateLimits } from './antigravity-usage-fetcher'

const success = (stdout: string): ProcessResult => ({
  code: 0,
  signal: null,
  timedOut: false,
  stdout,
  stderr: ''
})

it.each(['1.1.10', '1.1.11-beta', 'unrecognized', '1.1.11\n1.0.0'])(
  'never sends a model prompt when agy --version is unsafe: %s',
  async (version) => {
    const reading = await fetchAntigravityRateLimits({
      launch: { command: process.execPath, env: {}, authConfigured: true },
      signal: new AbortController().signal,
      resolveCwd: () => process.cwd(),
      runCommand: async (spec) => {
        if (spec.args?.includes('/usage')) {
          throw new Error('Unsafe prompt sent')
        }
        return success(version)
      }
    })
    expect(reading).toMatchObject({
      status: 'unavailable',
      usageMetadata: { failureKind: 'usage-unavailable' }
    })
  }
)

it('uses the read-only command only after a verified version and respects its launch environment', async () => {
  let usage: ProcessSpec | undefined
  const reading = await fetchAntigravityRateLimits({
    launch: {
      command: process.execPath,
      env: {
        HTTPS_PROXY: 'http://127.0.0.1:8000',
        GEMINI_API_KEY: 'remove',
        AGY_CLI_DISABLE_AUTO_UPDATE: 'false'
      },
      envToDelete: ['GEMINI_API_KEY'],
      authConfigured: true
    },
    signal: new AbortController().signal,
    platform: 'win32',
    resolveCwd: () => process.cwd(),
    runCommand: async (spec) => {
      if (spec.args?.includes('--version')) {
        return success('1.1.11')
      }
      usage = spec
      return success(
        JSON.stringify({
          status: 'SUCCESS',
          command: {
            name: 'usage',
            data: {
              groups: [
                {
                  name: 'Gemini Models',
                  buckets: [{ id: '5h', window: '5h', remaining_fraction: 0.25 }]
                }
              ]
            }
          }
        })
      )
    }
  })
  expect(reading).toMatchObject({
    status: 'ok',
    buckets: [{ usedPercent: 75, windowMinutes: 300 }]
  })
  expect(usage).toMatchObject({
    args: ['--log-file', 'NUL', '-p', '/usage', '--output-format', 'json'],
    timeoutMs: 30000,
    maxOutputBytes: 524288,
    killOnOutputLimit: true
  })
  expect(usage?.env).toEqual({
    HTTPS_PROXY: 'http://127.0.0.1:8000',
    AGY_CLI_DISABLE_AUTO_UPDATE: 'true'
  })
})

it('does not run usage after cancellation or a truncated version response', async () => {
  for (const cancel of [false, true]) {
    const controller = new AbortController()
    let usageAttempted = false
    const reading = await fetchAntigravityRateLimits({
      launch: { command: process.execPath, env: {}, authConfigured: true },
      signal: controller.signal,
      resolveCwd: () => process.cwd(),
      runCommand: async (spec) => {
        if (spec.args?.includes('/usage')) {
          usageAttempted = true
          throw new Error('Unsafe prompt sent')
        }
        if (cancel) {
          controller.abort()
        }
        return { ...success('1.1.11'), outputTruncated: !cancel }
      }
    })
    expect(reading.usageMetadata?.failureKind).toBe('usage-unavailable')
    expect(usageAttempted).toBe(false)
  }
})

it('never reuses version approval after a CLI downgrade or replacement during verification', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'antigravity-version-'))
  const command = join(directory, 'agy')
  const quota = JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [
          { name: 'Gemini Models', buckets: [{ id: '5h', window: '5h', remaining_fraction: 0.25 }] }
        ]
      }
    }
  })
  let replaceDuringVerification = false
  const runCommand = async (spec: ProcessSpec): Promise<ProcessResult> => {
    const version = await readFile(command, 'utf8')
    if (spec.args?.includes('--version')) {
      if (replaceDuringVerification) {
        await writeFile(command, '1.1.10')
      }
      return success(version)
    }
    if (version !== '1.1.11') {
      throw new Error('Unsafe prompt sent')
    }
    return success(quota)
  }
  const refresh = () =>
    fetchAntigravityRateLimits({
      launch: { command, env: {}, authConfigured: true },
      signal: new AbortController().signal,
      resolveCwd: () => directory,
      runCommand
    })
  try {
    await writeFile(command, '1.1.11')
    expect((await refresh()).status).toBe('ok')
    expect((await refresh()).status).toBe('ok')
    const original = await stat(command)
    await writeFile(command, '1.1.10')
    await utimes(command, original.atime, original.mtime)
    expect(await refresh()).toMatchObject({
      status: 'unavailable',
      usageMetadata: { failureKind: 'usage-unavailable' }
    })
    await writeFile(command, '1.1.11')
    replaceDuringVerification = true
    expect(await refresh()).toMatchObject({
      status: 'unavailable',
      error: 'The Antigravity CLI changed during version verification. Refresh quota to retry.'
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
