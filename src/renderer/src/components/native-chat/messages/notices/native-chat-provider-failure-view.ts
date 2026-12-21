import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import {
  TUI_AGENT_DISPLAY_NAMES,
  tuiAgentDisplayName
} from '../../../../../../shared/agent-launch/catalog/tui-agent-display-names'

export type NativeChatProviderFailureKind = 'quota' | 'rate-limit' | 'auth' | 'network' | 'unknown'

const CARDLESS_PROVIDER_FAILURE_KINDS: ReadonlySet<string> = new Set([
  'providerResponseFailed',
  'providerUnavailable',
  'providerSafetyStopped',
  'codexOfficialClientRequired'
])

export function isNativeChatCardlessProviderFailure(
  failure: { kind: string } | undefined,
  tone: 'warning' | 'error' | 'notice' | null
): boolean {
  return failure !== undefined
    ? CARDLESS_PROVIDER_FAILURE_KINDS.has(failure.kind)
    : tone === 'error'
}

export type NativeChatProviderFailureParse = {
  kind: NativeChatProviderFailureKind
  status: number | null
  remainingQuota: string | null
  requestId: string | null
  url: string | null
  cfRay: string | null
  rawText: string
  provider: string
}

export type NativeChatProviderFailureInput = {
  detail?: string | null
  text?: string | null
  frameHead?: string | null
  agentName?: string | null
  provider?: string | null
  fallbackProvider?: string
}

const AGENT_ALIASES: Readonly<Record<string, string>> = {
  agy: 'antigravity',
  'antigravity-cli': 'antigravity',
  'claude-code': 'claude',
  'codex-cli': 'codex',
  openai: 'codex',
  deepseek: 'deepseek'
}

export function nativeChatProviderDisplayName(
  agentName: string | null | undefined,
  provider: string | null | undefined,
  fallback = 'Provider'
): string {
  const named = agentName?.trim()
  if (named) {
    return named
  }
  const raw = provider?.trim()
  if (!raw) {
    return fallback
  }
  const normalized = raw.toLowerCase().replace(/\s+/g, '-')
  const canonical = AGENT_ALIASES[normalized] ?? normalized
  const known = tuiAgentDisplayName(canonical as TuiAgent)
  if (known) {
    return known
  }
  const alias = AGENT_ALIASES[canonical] ?? canonical
  const aliasKnown = tuiAgentDisplayName(alias as TuiAgent)
  if (aliasKnown) {
    return aliasKnown
  }
  if (canonical === 'deepseek') {
    return 'DeepSeek'
  }
  return TUI_AGENT_DISPLAY_NAMES[canonical as TuiAgent] ?? capitalize(raw)
}

function capitalize(value: string): string {
  return value.length > 0 ? `${value[0]!.toUpperCase()}${value.slice(1)}` : value
}

function uniqueParts(values: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>()
  const parts: string[] = []
  for (const value of values) {
    const trimmed = value?.trim()
    if (!trimmed || seen.has(trimmed)) {
      continue
    }
    seen.add(trimmed)
    parts.push(trimmed)
  }
  return parts
}

const HTTP_STATUS_PATTERNS: readonly RegExp[] = [
  /\b(?:unexpected\s+)?status\s+([45]\d{2})\b/i,
  /\bHTTP(?:\/\d(?:\.\d)?)?\s*(?:status)?\s*[:=]?\s*([45]\d{2})\b/i,
  /\bAPI Error:\s*([45]\d{2})\b/i,
  /(?:api[_\s-]?error|error[_\s-]?status|http[_\s-]?status|status[_\s-]?code|statuscode|status|code)["']?\s*[:=]\s*["']?([45]\d{2})\b/i,
  /\b([45]\d{2})\s+(?:Forbidden|Unauthorized|Too Many Requests|Bad Request|Payment Required)\b/i
]

function extractStatus(text: string): number | null {
  for (const pattern of HTTP_STATUS_PATTERNS) {
    const match = pattern.exec(text)
    if (match?.[1]) {
      const status = Number.parseInt(match[1], 10)
      if (status >= 400 && status <= 599) {
        return status
      }
    }
  }
  return null
}

const QUOTA_AMOUNT_PATTERNS: readonly RegExp[] = [
  /剩余额度\s*[:：=]?\s*([¥￥$＄]?\s*[-+]?\s*\d+(?:\.\d+)?)/i,
  /(?:remaining|left)\s*(?:quota|balance|credits?)\s*[:：=]?\s*([¥￥$＄]?\s*[-+]?\s*\d+(?:\.\d+)?)/i,
  /(?:quota|balance)\s*(?:remaining|left)?\s*[:：=]\s*([¥￥$＄]?\s*[-+]?\s*\d+(?:\.\d+)?)/i,
  /余额\s*[:：=]?\s*([¥￥$＄]?\s*[-+]?\s*\d+(?:\.\d+)?)/i,
  /额度\s*[:：=]?\s*([¥￥$＄]?\s*[-+]?\s*\d+(?:\.\d+)?)/i
]

function extractRemainingQuota(text: string): string | null {
  for (const pattern of QUOTA_AMOUNT_PATTERNS) {
    const match = pattern.exec(text)
    if (match?.[1]) {
      return normalizeQuotaAmount(match[1])
    }
  }
  return null
}

function normalizeQuotaAmount(value: string): string {
  return value.replace(/\s+/g, '').replace(/￥/g, '¥').replace(/＄/g, '$').replace(/−/g, '-')
}

const QUOTA_PATTERN =
  /余额|额度|欠费|insufficient[_ ](?:user[_ ])?quota|current user is in debt|exceeded your current quota|quota (?:exhausted|exceeded|insufficient)|usage_limit(?:_reached)?|insufficient[_ ]balance|credit[s]? (?:exhausted|insufficient|balance)|remaining\s+(?:quota|balance)|billing|payment required/i

const RATE_LIMIT_PATTERN =
  /rate[ _-]?limit|too many requests|限流|请求(?:过于)?频繁|频率(?:超限|限制)|overloaded|throttl/i

const AUTH_PATTERN =
  /unauthori[sz]ed|invalid[_ ]api[_ ]key|token (?:has )?expired|expired (?:token|session|credential)|authentication[_ ]?(?:failed|required)|failed to authenticate|invalid api token|access token is invalid|not authenticated|sign in again|access denied|登录态.*失效|登录.*过期|重新授权|鉴权失败|未授权|token.*失效/i

const NETWORK_PATTERN =
  /timed? ?out|timeout|etimedout|econnreset|econnrefused|econnaborted|enotfound|eai_again|enetunreach|network (?:error|connection|is unreachable)|fetch failed|socket hang up|connection (?:reset|refused|closed|interrupted|failed)|connection error|error 0\b|net::err_|offline|网络|超时|连接(?:中断|失败|关闭|断开|超时)|断网|无法连接/i

function classifyFailure(text: string, status: number | null): NativeChatProviderFailureKind {
  if (QUOTA_PATTERN.test(text)) {
    return 'quota'
  }
  if (status === 429 || RATE_LIMIT_PATTERN.test(text)) {
    return 'rate-limit'
  }
  if (status === 401 || AUTH_PATTERN.test(text)) {
    return 'auth'
  }
  if (NETWORK_PATTERN.test(text)) {
    return 'network'
  }
  return 'unknown'
}

function extractRequestId(text: string): string | null {
  const match =
    /\b(?:x[-_]request[-_]id|request[-_ ]?id|requestid)\b["']?\s*[:=：]\s*["']?([A-Za-z0-9._:-]+)/i.exec(
      text
    )
  return match?.[1] ?? null
}

function extractUrl(text: string): string | null {
  const labelled =
    /\b(?:request[-_ ]?url|url)\b["']?\s*[:=：]\s*["']?(https?:\/\/[^\s"'<>]+)/i.exec(text)
  const raw = labelled?.[1] ?? /(https?:\/\/[^\s"'<>]+)/i.exec(text)?.[1]
  return raw ? raw.replace(/[.,;)\]}]+$/, '') : null
}

function extractCfRay(text: string): string | null {
  const match = /\bcf[-_ ]?ray\b["']?\s*[:=：]\s*["']?([A-Za-z0-9-]+)/i.exec(text)
  return match?.[1] ?? null
}

export function parseNativeChatProviderFailure(
  input: NativeChatProviderFailureInput
): NativeChatProviderFailureParse {
  const searchText = uniqueParts([input.detail, input.text, input.frameHead]).join('\n')
  const rawText = uniqueParts(
    input.detail?.trim() ? [input.detail, input.frameHead] : [input.text, input.frameHead]
  ).join('\n\n')
  const status = extractStatus(searchText)
  return {
    kind: classifyFailure(searchText, status),
    status,
    remainingQuota: extractRemainingQuota(searchText),
    requestId: extractRequestId(searchText),
    url: extractUrl(searchText),
    cfRay: extractCfRay(searchText),
    rawText,
    provider: nativeChatProviderDisplayName(
      input.agentName,
      input.provider,
      input.fallbackProvider ?? 'Provider'
    )
  }
}
