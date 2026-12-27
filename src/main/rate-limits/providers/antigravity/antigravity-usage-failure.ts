import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import type {
  ProviderRateLimits,
  UsageRateLimitFailureKind
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

type UsageFailure = {
  kind: UsageRateLimitFailureKind
  message: string
  status: 'error' | 'unavailable'
  code?: string
  errorType?: string
  resetsInMs?: number
}

const failureCopy = {
  'keychain-unavailable': 'Unlock the Antigravity credential store to read quota.',
  'no-subscription':
    'Your Google account needs Antigravity eligibility verification. Open Antigravity to verify your account, or choose another eligible account, then refresh quota.',
  'missing-credentials': 'Sign in to Antigravity, then refresh quota.',
  'stale-token':
    'The Antigravity login has expired or was rejected. Sign in again, then refresh quota.',
  network:
    'Antigravity could not reach its quota service. Check the connection and proxy, then refresh.',
  'cli-unavailable':
    'The official Antigravity CLI could not be started. Check that agy is installed and executable.',
  'rate-limited': 'Antigravity temporarily limited quota requests. Try again later.',
  server: 'The Antigravity quota service returned a server error.',
  'usage-unavailable': 'The official Antigravity quota request could not complete.',
  unknown:
    'An unexpected error prevented the Antigravity quota request. See the local diagnostic category.'
} as const

export class AntigravityUsageCredentialStoreLockedError extends Error {
  constructor() {
    super(failureCopy['keychain-unavailable'])
    this.name = 'AntigravityUsageCredentialStoreLockedError'
  }
}

function failure(
  kind: keyof typeof failureCopy,
  code?: string,
  errorType?: string,
  resetsInMs?: number
): UsageFailure {
  return {
    kind,
    message: failureCopy[kind],
    status: ['no-subscription', 'missing-credentials', 'stale-token'].includes(kind)
      ? 'unavailable'
      : 'error',
    code,
    errorType,
    ...(resetsInMs !== undefined ? { resetsInMs } : {})
  }
}

/** Parse durations like "Resets in 2h 15m", "resets in 45m", or "Resets in 1d 3h 20m". */
export function parseAntigravityResetCountdownMs(text: string): number | null {
  const match =
    /\bresets?\s+in\s+((?:\d+\s*(?:d|day|days|h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)\s*,?\s*)+)/i.exec(
      text
    )
  if (!match) {
    return null
  }
  const segment = match[1]
  let totalMs = 0
  let matched = false
  const unitPattern =
    /(\d+)\s*(d|day|days|h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)\b/gi
  for (const part of segment.matchAll(unitPattern)) {
    const value = Number.parseInt(part[1], 10)
    if (!Number.isFinite(value) || value < 0) {
      continue
    }
    matched = true
    const unit = part[2].toLowerCase()
    if (unit.startsWith('d')) {
      totalMs += value * 24 * 60 * 60 * 1000
    } else if (unit.startsWith('h')) {
      totalMs += value * 60 * 60 * 1000
    } else if (unit.startsWith('m')) {
      totalMs += value * 60 * 1000
    } else if (unit.startsWith('s')) {
      totalMs += value * 1000
    }
  }
  return matched && totalMs > 0 ? totalMs : null
}

const codeKinds: Readonly<Record<string, keyof typeof failureCopy>> = {
  ENOENT: 'cli-unavailable',
  EACCES: 'cli-unavailable',
  EPERM: 'cli-unavailable',
  ECONNREFUSED: 'network',
  ECONNRESET: 'network',
  ENOTFOUND: 'network',
  ETIMEDOUT: 'network',
  EHOSTUNREACH: 'network',
  ENETUNREACH: 'network',
  EAI_AGAIN: 'network',
  UND_ERR_CONNECT_TIMEOUT: 'network',
  DEADLINE_EXCEEDED: 'network',
  UNAUTHENTICATED: 'missing-credentials',
  INVALID_GRANT: 'stale-token',
  RESOURCE_EXHAUSTED: 'rate-limited',
  INTERNAL: 'server',
  CANCELLED: 'usage-unavailable',
  '401': 'missing-credentials',
  '429': 'rate-limited',
  '500': 'server',
  '503': 'server'
}

function knownCode(value: unknown): string | undefined {
  const code =
    typeof value === 'string' || typeof value === 'number' ? String(value).toUpperCase() : ''
  return Object.hasOwn(codeKinds, code) ? code : undefined
}

function classifyMessage(message: string, code?: string): UsageFailure {
  const resetsInMs = parseAntigravityResetCountdownMs(message) ?? undefined
  if (
    /not eligible for Antigravity|verify your account.*(?:continue|Antigravity)/is.test(message)
  ) {
    return failure('no-subscription', 'ACCOUNT_NOT_ELIGIBLE')
  }
  if (code) {
    return failure(codeKinds[code], code, undefined, resetsInMs)
  }
  if (
    /\b(?:quota\s+exhausted|rate\s*limit(?:ed)?|too\s+many\s+requests|resource_exhausted)\b/i.test(
      message
    ) &&
    resetsInMs !== undefined
  ) {
    return failure('rate-limited', 'RESOURCE_EXHAUSTED', undefined, resetsInMs)
  }
  if (
    /\b(?:invalid_grant|token (?:has )?expired|expired (?:access |refresh )?token)\b/i.test(message)
  ) {
    return failure('stale-token')
  }
  if (/\b(?:not (?:logged|signed) in|unauthenticated|authentication required)\b/i.test(message)) {
    return failure('missing-credentials')
  }
  if (
    /\b(?:dial tcp|connection (?:refused|reset)|network (?:is )?unreachable|no such host|TLS handshake|proxyconnect|deadline exceeded)\b/i.test(
      message
    )
  ) {
    return failure('network')
  }
  return failure('usage-unavailable')
}

const errorEnvelope = lazyZodSchema(() =>
  z.object({
    status: z.literal('ERROR'),
    error: z
      .union([
        z.string(),
        z.object({
          message: z.string().optional(),
          code: z.union([z.string(), z.number()]).optional()
        })
      ])
      .optional(),
    response: z.string().optional()
  })
)

export function parseAntigravityUsageError(stdout: string): UsageFailure | null {
  let value: unknown
  try {
    value = JSON.parse(stdout.trim())
  } catch {
    return null
  }
  const parsed = errorEnvelope.safeParse(value)
  if (!parsed.success) {
    return null
  }
  const { error, response } = parsed.data
  return classifyMessage(
    `${typeof error === 'string' ? error : (error?.message ?? '')}\n${response ?? ''}`,
    typeof error === 'object' ? knownCode(error.code) : undefined
  )
}

export function describeAntigravityProcessFailure(stderr: string): UsageFailure {
  return classifyMessage(stderr)
}

export function describeAntigravityThrownError(error: unknown): UsageFailure {
  if (error instanceof AntigravityUsageCredentialStoreLockedError) {
    return failure('keychain-unavailable', 'CREDENTIAL_STORE_LOCKED')
  }
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? knownCode(error.code)
      : undefined
  const errorType =
    error instanceof Error &&
    ['Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError'].includes(error.name)
      ? error.name
      : 'unknown'
  return code ? failure(codeKinds[code], code, errorType) : failure('unknown', undefined, errorType)
}

export function antigravityFailureReading(
  problem: UsageFailure,
  stage: 'prepare' | 'version' | 'usage',
  updatedAt: number = Date.now()
): ProviderRateLimits {
  // Only fixed categories and allowlisted codes reach logs; CLI output can contain auth URLs.
  console.warn('[rate-limits] Antigravity quota failed', {
    stage,
    kind: problem.kind,
    code: problem.code,
    errorType: problem.errorType
  })
  if (problem.kind === 'rate-limited' && problem.resetsInMs !== undefined) {
    const resetsAt = updatedAt + problem.resetsInMs
    return {
      provider: 'antigravity',
      session: {
        usedPercent: 100,
        windowMinutes: 300,
        resetsAt,
        resetDescription: null
      },
      weekly: null,
      updatedAt,
      status: 'ok',
      error: null,
      usageMetadata: {
        source: 'cli',
        attemptedSources: ['cli'],
        retryAtMs: resetsAt
      }
    }
  }
  return {
    provider: 'antigravity',
    session: null,
    weekly: null,
    updatedAt,
    status: problem.status,
    error: problem.message,
    usageMetadata: { source: 'cli', attemptedSources: ['cli'], failureKind: problem.kind }
  }
}
