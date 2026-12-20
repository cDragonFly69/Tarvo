// Downloads installer scripts through the proxy-aware fetcher and runs installer child processes.

import { access } from 'node:fs/promises'
import { dirname } from 'node:path'
import { runProcess } from '@tavro/process-host'
import type { ProcessResult, ProcessSpec } from '@tavro/process-host/process-spec'
import type { ProxyCliInstallErrorCode } from '../../shared/network/proxy-cli-install'
import { stripAnsiControlSequences } from '../../shared/source-control/ai/generation/commit-message-agent-output'
import type { ProxyCliInstallFetch } from './proxy-cli-install-network'

export const INSTALLER_SCRIPT_MAX_BYTES = 1024 * 1024
export const INSTALLER_SCRIPT_TIMEOUT_MS = 60_000
export const INSTALLER_PROCESS_TIMEOUT_MS = 10 * 60_000
export const INSTALLER_OUTPUT_LIMIT_BYTES = 64 * 1024
const INSTALLER_ERROR_EXCERPT_CHARS = 1_500

export class ProxyCliInstallRunError extends Error {
  constructor(
    readonly errorCode: ProxyCliInstallErrorCode,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options)
    this.name = 'ProxyCliInstallRunError'
  }
}

export type InstallerProcessRunner = (spec: ProcessSpec) => Promise<ProcessResult>

function describeOutput(result: ProcessResult): string {
  const merged = stripAnsiControlSequences(
    [result.stderr.trim(), result.stdout.trim()].filter(Boolean).join('\n')
  ).trim()
  if (!merged) {
    return ''
  }
  return merged.length > INSTALLER_ERROR_EXCERPT_CHARS
    ? merged.slice(-INSTALLER_ERROR_EXCERPT_CHARS)
    : merged
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError')
}

function combineSignal(
  signal: AbortSignal | undefined,
  timeoutMs: number
): {
  signal: AbortSignal
  timeout: AbortSignal
} {
  const timeout = AbortSignal.timeout(timeoutMs)
  return {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    timeout
  }
}

export async function downloadInstallerScript(
  fetchImpl: ProxyCliInstallFetch,
  url: string,
  options: { signal?: AbortSignal; timeoutMs?: number } = {}
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? INSTALLER_SCRIPT_TIMEOUT_MS
  const { signal, timeout } = combineSignal(options.signal, timeoutMs)
  try {
    const response = await fetchImpl(url, {
      redirect: 'follow',
      cache: 'no-store',
      headers: { Accept: 'text/plain, application/octet-stream;q=0.9, */*;q=0.5' },
      signal
    })
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined)
      throw new ProxyCliInstallRunError(
        'downloadFailed',
        `Installer script request failed (HTTP ${response.status}).`
      )
    }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) {
          break
        }
        if (!value || value.byteLength === 0) {
          continue
        }
        total += value.byteLength
        if (total > INSTALLER_SCRIPT_MAX_BYTES) {
          await reader.cancel().catch(() => undefined)
          throw new ProxyCliInstallRunError(
            'downloadFailed',
            'The installer script was larger than expected.'
          )
        }
        chunks.push(value)
      }
    } catch (error) {
      await reader.cancel().catch(() => undefined)
      throw error
    }
    const text = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8')
    if (!text.trim()) {
      throw new ProxyCliInstallRunError('downloadFailed', 'The installer script was empty.')
    }
    return text
  } catch (error) {
    if (signal.aborted) {
      if (options.signal?.aborted) {
        throw abortReason(options.signal)
      }
      if (timeout.aborted) {
        throw new ProxyCliInstallRunError('timedOut', 'Downloading the installer script timed out.')
      }
    }
    if (error instanceof ProxyCliInstallRunError) {
      throw error
    }
    throw new ProxyCliInstallRunError(
      'downloadFailed',
      error instanceof Error ? error.message : String(error),
      { cause: error }
    )
  }
}

async function runProcessStep(
  spec: ProcessSpec,
  label: string,
  signal: AbortSignal | undefined,
  runner: InstallerProcessRunner
): Promise<void> {
  let result: ProcessResult
  try {
    result = await runner(spec)
  } catch (error) {
    if (signal?.aborted) {
      throw abortReason(signal)
    }
    throw new ProxyCliInstallRunError(
      'installFailed',
      `${label} could not start: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    )
  }
  if (signal?.aborted) {
    throw abortReason(signal)
  }
  if (result.timedOut) {
    throw new ProxyCliInstallRunError('timedOut', `${label} timed out.`)
  }
  if (result.code !== 0) {
    const output = describeOutput(result)
    throw new ProxyCliInstallRunError(
      'installFailed',
      output
        ? `${label} exited with code ${result.code ?? result.signal}: ${output}`
        : `${label} exited with code ${result.code ?? result.signal}.`
    )
  }
}

export async function runInstallerScript(
  input: {
    scriptPath: string
    shell: 'posix' | 'windows'
    env: Record<string, string>
    signal?: AbortSignal
    timeoutMs?: number
  },
  runner: InstallerProcessRunner = runProcess
): Promise<void> {
  const [program, args] =
    input.shell === 'windows'
      ? ([
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', input.scriptPath]
        ] as const)
      : ([
          await access('/bin/bash').then(
            () => '/bin/bash',
            () => 'sh'
          ),
          [input.scriptPath]
        ] as const)
  await runProcessStep(
    {
      program,
      args: [...args],
      cwd: dirname(input.scriptPath),
      env: input.env,
      timeoutMs: input.timeoutMs ?? INSTALLER_PROCESS_TIMEOUT_MS,
      signal: input.signal,
      maxOutputBytes: INSTALLER_OUTPUT_LIMIT_BYTES,
      terminationBarrier: true
    },
    `The ${input.shell === 'windows' ? 'PowerShell' : 'shell'} installer`,
    input.signal,
    runner
  )
}

export async function runNpmInstaller(
  input: {
    packageName: string
    env: Record<string, string>
    platform?: NodeJS.Platform
    signal?: AbortSignal
    timeoutMs?: number
  },
  runner: InstallerProcessRunner = runProcess
): Promise<void> {
  const platform = input.platform ?? process.platform
  await runProcessStep(
    {
      program: platform === 'win32' ? 'npm.cmd' : 'npm',
      args: ['install', '--global', input.packageName, '--no-audit', '--no-fund'],
      env: input.env,
      timeoutMs: input.timeoutMs ?? INSTALLER_PROCESS_TIMEOUT_MS,
      signal: input.signal,
      maxOutputBytes: INSTALLER_OUTPUT_LIMIT_BYTES,
      terminationBarrier: true
    },
    `npm install ${input.packageName}`,
    input.signal,
    runner
  )
}
