/**
 * 复刻自 Muyu `out/shared/muyu/environment-check/ai-restricted-regions.js`。
 * Anthropic/Claude 不支持地区规则 + 代理 IP 的机房/ISP 归类。
 */
import {
  isMainlandChinaCountry,
  isMainlandChinaTimezone,
  normalizeCountryCode
} from './mainland-china-signals'

export const CLOCK_SKEW_WARN_THRESHOLD_MS = 5 * 60 * 1_000

const CLAUDE_RESTRICTED_ISO2_CODES = new Set([
  'AF',
  'BY',
  'CD',
  'CF',
  'CN',
  'CU',
  'ER',
  'HK',
  'IR',
  'KP',
  'LY',
  'ML',
  'MM',
  'MO',
  'RU',
  'SO',
  'SS',
  'SY',
  'UA',
  'VE',
  'YE'
])

const ISO3_TO_RESTRICTED_ISO2: Record<string, string> = {
  AFG: 'AF',
  BLR: 'BY',
  COD: 'CD',
  CAF: 'CF',
  CHN: 'CN',
  CUB: 'CU',
  ERI: 'ER',
  HKG: 'HK',
  IRN: 'IR',
  PRK: 'KP',
  LBY: 'LY',
  MLI: 'ML',
  MMR: 'MM',
  MAC: 'MO',
  RUS: 'RU',
  SOM: 'SO',
  SSD: 'SS',
  SYR: 'SY',
  UKR: 'UA',
  VEN: 'VE',
  YEM: 'YE'
}

const RESTRICTED_COUNTRY_NAMES_RE =
  /\b(hong\s*kong|macau|macao|russia|russian\s+federation|belarus|iran|north\s+korea|dprk|syria|cuba|venezuela|myanmar|burma|crimea|donetsk|luhansk)\b/i

const CLAUDE_RESTRICTED_IANA_TIMEZONES = new Set([
  'asia/hong_kong',
  'asia/macau',
  'asia/macao',
  'asia/pyongyang',
  'asia/tehran',
  'asia/damascus',
  'america/havana',
  'america/caracas',
  'europe/moscow',
  'europe/minsk',
  'europe/simferopol'
])

const DATACENTER_ASNS = new Set([
  9009, // M247
  14061, // DigitalOcean
  14618, // AWS
  15169, // Google Cloud
  16276, // OVH
  16509, // AWS
  20473, // Choopa / Vultr
  24940, // Hetzner
  31898, // Oracle Cloud
  36352, // ColoCrossing
  37963, // Alibaba Cloud
  40021, // Contabo
  45090, // Tencent Cloud
  45102, // Alibaba Cloud
  46562, // Performive
  51167, // Contabo
  60068, // Datacamp / CDN77
  63949, // Linode / Akamai Connected Cloud
  132203, // Tencent Cloud
  136907, // Huawei Cloud
  212238, // Datacamp
  213230, // Hetzner
  396982 // Google Cloud
])

const DATACENTER_ISP_RE =
  /\b(amazon|aws|ec2|digitalocean|vultr|choopa|constant\s+company|linode|hetzner|ovh|ovhcloud|contabo|m247|datacamp|cdn77|leaseweb|colocrossing|racknerd|multacom|sharktech|zenlayer|alibaba\s*cloud|aliyun|tencent\s*cloud|huawei\s*cloud|google\s*cloud|oracle\s*cloud|kamatera|upcloud|scaleway|hostinger|psychz|quadranet|frantech|buyvm|dmit|bandwagon|it7\s*networks)\b/i

export function normalizeExtendedCountryCode(code: string | null | undefined): string | null {
  if (!code) {
    return null
  }
  const upper = code.trim().toUpperCase()
  if (ISO3_TO_RESTRICTED_ISO2[upper]) {
    return ISO3_TO_RESTRICTED_ISO2[upper]!
  }
  return normalizeCountryCode(upper)
}

export function isClaudeRestrictedCountry(
  countryCode: string | null | undefined,
  countryName?: string | null
): boolean {
  if (isMainlandChinaCountry(countryCode, countryName)) {
    return true
  }
  const normalized = normalizeExtendedCountryCode(countryCode)
  if (normalized && CLAUDE_RESTRICTED_ISO2_CODES.has(normalized)) {
    return true
  }
  if (!normalized && countryName) {
    return RESTRICTED_COUNTRY_NAMES_RE.test(countryName.trim())
  }
  return false
}

export function isClaudeRestrictedTimezone(
  timezone: string | null | undefined,
  rawTimezoneName?: string | null
): boolean {
  if (isMainlandChinaTimezone(timezone, rawTimezoneName)) {
    return true
  }
  for (const candidate of [timezone, rawTimezoneName]) {
    if (candidate && CLAUDE_RESTRICTED_IANA_TIMEZONES.has(candidate.trim().toLowerCase())) {
      return true
    }
  }
  return false
}

export function parseAsnNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) {
    return raw
  }
  if (typeof raw === 'string') {
    const match = /^(?:AS)?(\d+)$/i.exec(raw.trim())
    if (match?.[1]) {
      const parsed = Number(match[1])
      return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
    }
  }
  return null
}

export function classifyProxyIpHostingKind(
  isp: string | null | undefined,
  asn: number | null | undefined
): 'datacenter' | 'isp' | 'unknown' {
  if (typeof asn === 'number' && DATACENTER_ASNS.has(asn)) {
    return 'datacenter'
  }
  const label = isp?.trim() ?? ''
  if (label && DATACENTER_ISP_RE.test(label)) {
    return 'datacenter'
  }
  if (label || (typeof asn === 'number' && asn > 0)) {
    return 'isp'
  }
  return 'unknown'
}
