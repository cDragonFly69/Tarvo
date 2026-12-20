// Adapted from Pulse, Copyright (c) 2026 qunqin24, Apache-2.0.
import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { runProcess } from '@tavro/process-host'
import { hasReachedAppVersion } from '../../../../shared/app-lifecycle/identity/app-version'
import { stripAnsiEscapeSequences } from '../../../../shared/terminal/protocol/escape/ansi-escape-sequences'
import type {
  ProviderRateLimits,
  UsageRateLimitFailureKind
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { resolveHiddenProbeCwdAsync } from '../../../lib/hidden-probe-cwd'
import { decodeAntigravityQuota } from './rust-antigravity-quota'
import {
  antigravityFailureReading,
  describeAntigravityProcessFailure,
  describeAntigravityThrownError,
  parseAntigravityUsageError
} from './antigravity-usage-failure'

const MINIMUM_USAGE_VERSION = '1.1.11'
// First agy release with the dedicated `agy usage --json` subcommand (matches t3code@734ca3fe).
const USAGE_SUBCOMMAND_VERSION = '1.5.22'
const VERSION_TIMEOUT_MS = 10_000
const USAGE_TIMEOUT_MS = 30_000
const VERSION_MAX_OUTPUT_BYTES = 4 * 1024
const USAGE_MAX_OUTPUT_BYTES = 512 * 1024

const verifiedCommandsByRunner = new WeakMap<
  typeof runProcess,
  Map<string, { fingerprint: string; version: string }>
>()

async function commandFingerprint(command: string): Promise<string> {
  const info = await stat(command)
  return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs, info.mode].join(':')
}

export type AntigravityUsageLaunch = {
  command: string | null
  env: NodeJS.ProcessEnv
  envToDelete?: readonly string[]
  authConfigured: boolean
  accountId?: string | null
  args?: readonly string[]
  minimumVersion?: string
}

export type AntigravityUsageLaunchResolver = (
  signal: AbortSignal
) => Promise<AntigravityUsageLaunch>

export type FetchAntigravityRateLimitsOptions = {
  launch: AntigravityUsageLaunch
  signal: AbortSignal
  runCommand?: typeof runProcess
  resolveCwd?: () => string | Promise<string>
  platform?: NodeJS.Platform
  now?: () => number
}

function antigravityUsageFailure(
  status: 'unavailable' | 'error',
  failureKind: UsageRateLimitFailureKind,
  error: string,
  updatedAt: number = Date.now()
): ProviderRateLimits {
  return {
    provider: 'antigravity',
    session: null,
    weekly: null,
    updatedAt,
    error,
    status,
    usageMetadata: { source: 'cli', attemptedSources: ['cli'], failureKind }
  }
}

// Before 1.1.11, print-mode slash commands are sent to the model as paid prompts.
export function antigravityVersionSupportsUsage(stdout: string): boolean {
  return hasReachedAppVersion(stripAnsiEscapeSequences(stdout).trim(), MINIMUM_USAGE_VERSION)
}

export async function fetchAntigravityRateLimits(
  options: FetchAntigravityRateLimitsOptions
): Promise<ProviderRateLimits> {
  const now = options.now ?? Date.now
  const fail = (
    status: 'unavailable' | 'error',
    kind: UsageRateLimitFailureKind,
    message: string
  ): ProviderRateLimits => antigravityUsageFailure(status, kind, message, now())
  const cancelled = (): ProviderRateLimits =>
    fail('error', 'usage-unavailable', 'Antigravity usage refresh was cancelled.')
  const { launch, signal } = options
  if (signal.aborted) {
    return cancelled()
  }
  if (!launch.authConfigured) {
    return fail('unavailable', 'missing-credentials', 'Sign in to Antigravity to show quota.')
  }
  if (!launch.command || !isAbsolute(launch.command)) {
    return fail(
      'unavailable',
      'cli-unavailable',
      'The official Antigravity CLI (agy) was not found.'
    )
  }
  const run = options.runCommand ?? runProcess
  const env: NodeJS.ProcessEnv = { ...launch.env }
  for (const key of launch.envToDelete ?? []) {
    delete env[key]
  }
  env.AGY_CLI_DISABLE_AUTO_UPDATE = 'true'
  let stage: 'prepare' | 'version' | 'usage' = 'prepare'
  try {
    const spec = {
      program: launch.command,
      env,
      cwd: await (options.resolveCwd ?? resolveHiddenProbeCwdAsync)(),
      signal,
      killOnOutputLimit: true
    }
    stage = 'version'
    let verifiedCommands = verifiedCommandsByRunner.get(run)
    if (!verifiedCommands) {
      verifiedCommands = new Map()
      verifiedCommandsByRunner.set(run, verifiedCommands)
    }
    const fingerprint = await commandFingerprint(launch.command)
    if (signal.aborted) {
      return cancelled()
    }
    if (verifiedCommands.get(launch.command)?.fingerprint !== fingerprint) {
      verifiedCommands.delete(launch.command)
      const version = await run({
        ...spec,
        args: ['--version'],
        timeoutMs: VERSION_TIMEOUT_MS,
        maxOutputBytes: VERSION_MAX_OUTPUT_BYTES
      })
      if (signal.aborted) {
        return cancelled()
      }
      if (
        version.code !== 0 ||
        version.timedOut ||
        version.signal !== null ||
        version.outputTruncated ||
        !antigravityVersionSupportsUsage(version.stdout)
      ) {
        return fail(
          'unavailable',
          'usage-unavailable',
          'Antigravity quota requires a verified agy version 1.1.11 or newer. Update the CLI and refresh.'
        )
      }
      if ((await commandFingerprint(launch.command)) !== fingerprint) {
        return fail(
          'unavailable',
          'usage-unavailable',
          'The Antigravity CLI changed during version verification. Refresh quota to retry.'
        )
      }
      verifiedCommands.set(launch.command, {
        fingerprint,
        version: stripAnsiEscapeSequences(version.stdout).trim()
      })
    }
    const verifiedVersion = verifiedCommands.get(launch.command)!.version
    const minimumVersion = launch.minimumVersion ?? MINIMUM_USAGE_VERSION
    if (!hasReachedAppVersion(verifiedVersion, minimumVersion)) {
      return fail(
        'unavailable',
        'usage-unavailable',
        `Antigravity account quota requires agy ${minimumVersion} or newer. Update the CLI and refresh.`
      )
    }
    if (signal.aborted) {
      return cancelled()
    }
    stage = 'usage'
    const useUsageSubcommand = hasReachedAppVersion(verifiedVersion, USAGE_SUBCOMMAND_VERSION)
    const result = await run({
      ...spec,
      args: useUsageSubcommand
        ? [...(launch.args ?? []), 'usage', '--json']
        : [
            ...(launch.args ?? []),
            '--log-file',
            (options.platform ?? process.platform) === 'win32' ? 'NUL' : '/dev/null',
            '-p',
            '/usage',
            '--output-format',
            'json'
          ],
      timeoutMs: USAGE_TIMEOUT_MS,
      maxOutputBytes: USAGE_MAX_OUTPUT_BYTES
    })
    if (signal.aborted) {
      return cancelled()
    }
    if (result.timedOut || result.signal !== null) {
      return fail(
        'error',
        'usage-unavailable',
        'The Antigravity quota request did not finish in time.'
      )
    }
    if (result.outputTruncated) {
      return fail('error', 'parse', 'The Antigravity quota response exceeded the output limit.')
    }
    if (result.code === 0) {
      const reading = await decodeAntigravityQuota(result.stdout, now(), signal)
      if (reading) {
        return reading
      }
    }
    const officialError = parseAntigravityUsageError(result.stdout)
    if (officialError) {
      return antigravityFailureReading(officialError, 'usage', now())
    }
    if (result.code !== 0) {
      return antigravityFailureReading(
        describeAntigravityProcessFailure(result.stderr),
        'usage',
        now()
      )
    }
    return fail('error', 'parse', 'The Antigravity CLI returned an unrecognized quota response.')
  } catch (error) {
    return signal.aborted
      ? cancelled()
      : antigravityFailureReading(describeAntigravityThrownError(error), stage, now())
  }
}
