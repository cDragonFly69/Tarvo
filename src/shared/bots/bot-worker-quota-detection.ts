// Whether a worker failure means its provider or account ran out of quota, never a network blip.
import { usageLimitResetsAt } from '../agent-session/failures/agent-session-usage-limit'

export type BotWorkerQuotaKind =
  | 'usage-limit'
  | 'insufficient-quota'
  | 'quota-exceeded'
  | 'credits-exhausted'
  | 'balance-insufficient'

export type BotWorkerQuotaDetection = {
  kind: BotWorkerQuotaKind
  /** Short single-line summary of what the provider said. */
  detail: string
  /** Epoch ms when the quota resets, when the provider gave one. */
  resetsAt?: number
}

export type BotWorkerQuotaDetectionInput = {
  /** Structured failure kind, such as `usageLimitReached`. */
  failureKind?: string | null
  text?: string | null
  error?: string | null
  detail?: string | null
  reason?: string | null
  resetsAt?: number | null
  usageLimit?: { resetsAt?: number | null } | null
  now?: number
}

const STRUCTURED_QUOTA_KINDS: Readonly<Record<string, BotWorkerQuotaKind>> = {
  usagelimitreached: 'usage-limit',
  usagereservereached: 'usage-limit',
  insufficientquota: 'insufficient-quota',
  insufficientbalance: 'balance-insufficient',
  quotaexceeded: 'quota-exceeded',
  quotareached: 'quota-exceeded',
  quotaexhausted: 'quota-exceeded',
  outofcredits: 'credits-exhausted',
  creditsexhausted: 'credits-exhausted'
}

// Structured kinds that mean something other than exhausted quota: never fall through to text.
const NON_QUOTA_KINDS: ReadonlySet<string> = new Set([
  'network',
  'timeout',
  'server',
  'providerunavailable',
  'providerretrying',
  'providerresponsefailed',
  'overloaded',
  'ratelimited',
  'ratelimit',
  'authenticationrequired',
  'notsignedin',
  'staletoken',
  'modelunavailable',
  'startfailed',
  'neverready',
  'hostfault',
  'hoststopped',
  'cancelled',
  'canceled'
])

const QUOTA_PATTERNS: readonly {
  kind: BotWorkerQuotaKind
  detail: (text: string) => string
  pattern: RegExp
}[] = [
  {
    kind: 'balance-insufficient',
    detail: () => 'Insufficient balance',
    pattern:
      /insufficient[_ ]?balance|balance (?:is )?(?:insufficient|too low)|(?:\u4f59\u989d|\u8d26\u6237\u4f59\u989d|\u989d\u5ea6)\u4e0d\u8db3/i
  },
  {
    kind: 'insufficient-quota',
    detail: () => 'insufficient_quota',
    pattern: /insufficient[_ ]?quota|exceeded your current quota/i
  },
  {
    kind: 'credits-exhausted',
    detail: () => 'Credits exhausted',
    pattern:
      /out of credits?|credits? (?:exhausted|depleted|ran out)|no credits? remaining|extra usage (?:has )?run out/i
  },
  {
    kind: 'quota-exceeded',
    detail: (text) =>
      /individual quota reached/i.test(text) ? 'Individual quota reached' : 'Quota exceeded',
    pattern:
      /individual quota reached|resource_exhausted|quota (?:has been |was |is )?(?:exceeded|exhausted|reached)|quota_exceeded|out of quota|\u914d\u989d(?:\u5df2)?(?:\u7528\u5c3d|\u8017\u5c3d|\u8fbe\u5230\u4e0a\u9650|\u8d85\u9650|\u8d85\u51fa)|\u989d\u5ea6(?:\u5df2)?(?:\u7528\u5c3d|\u8017\u5c3d|\u8fbe\u5230\u4e0a\u9650)/i
  },
  {
    kind: 'usage-limit',
    detail: (text) =>
      /claude ai usage limit reached/i.test(text)
        ? 'Claude AI usage limit reached'
        : 'Usage limit reached',
    pattern:
      /claude ai usage limit reached|all available accounts have exhausted|(?:hit|reached)\s+(?:your|the)\s+(?:(?:usage|session|weekly|model)\s+)?limit|usage limit(?: reached| exceeded| hit)?|out of extra usage/i
  }
]

const TRANSIENT_FAILURE =
  /econnreset|econnrefused|etimedout|enotfound|fetch failed|network error|socket hang up|timed out|timeout|bad gateway|gateway timeout|service unavailable|internal server error|overloaded|\b(?:502|503|504)\b/i

function singleLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 160)
}

function resetAtOf(
  input: BotWorkerQuotaDetectionInput,
  text: string,
  now: number
): number | undefined {
  const direct = input.usageLimit?.resetsAt ?? input.resetsAt
  if (typeof direct === 'number' && Number.isFinite(direct) && direct > 0) {
    return usageLimitResetsAt(direct, now)
  }
  const iso =
    /reset(?:s)?(?:\s+(?:at|on))?[:\s]+(\d{4}-\d{2}-\d{2}T[0-9:.]+(?:Z|[+-]\d{2}:?\d{2}))/i.exec(
      text
    )
  if (iso) {
    const valid = usageLimitResetsAt(Date.parse(iso[1]!), now)
    if (valid !== undefined) {
      return valid
    }
  }
  const epoch = /Claude AI usage limit reached\|(\d{9,11})/i.exec(text)
  if (epoch) {
    return usageLimitResetsAt(Number(epoch[1]) * 1000, now)
  }
  return undefined
}

/** Whether a worker failure is quota exhaustion; null for anything else. */
export function detectBotWorkerQuotaExhaustion(
  input: BotWorkerQuotaDetectionInput
): BotWorkerQuotaDetection | null {
  const now = input.now ?? Date.now()
  const rawKind = input.failureKind?.trim()
  const kindKey = rawKind?.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (kindKey) {
    const structured = STRUCTURED_QUOTA_KINDS[kindKey]
    if (structured) {
      const resetsAt = resetAtOf(input, '', now)
      return {
        kind: structured,
        detail: defaultDetail(structured),
        ...(resetsAt !== undefined ? { resetsAt } : {})
      }
    }
    if (NON_QUOTA_KINDS.has(kindKey)) {
      return null
    }
  }
  const text = [input.error, input.detail, input.reason, input.text]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .map((part) => part.trim())
    .join('\n')
  if (!text) {
    return null
  }
  if (TRANSIENT_FAILURE.test(text)) {
    return null
  }
  for (const entry of QUOTA_PATTERNS) {
    if (!entry.pattern.test(text)) {
      continue
    }
    const resetsAt = resetAtOf(input, text, now)
    return {
      kind: entry.kind,
      detail: singleLine(entry.detail(text)),
      ...(resetsAt !== undefined ? { resetsAt } : {})
    }
  }
  return null
}

function defaultDetail(kind: BotWorkerQuotaKind): string {
  switch (kind) {
    case 'usage-limit':
      return 'Usage limit reached'
    case 'insufficient-quota':
      return 'insufficient_quota'
    case 'quota-exceeded':
      return 'Quota exceeded'
    case 'credits-exhausted':
      return 'Credits exhausted'
    case 'balance-insufficient':
      return 'Insufficient balance'
  }
}
