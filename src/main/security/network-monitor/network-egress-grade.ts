import type {
  NetworkEgress,
  NetworkEgressGrade,
  NetworkExitKind
} from '../../../shared/security/network-monitor-types'

export type EgressSignals = {
  ip?: string
  countryCode?: string
  countryName?: string
  city?: string
  region?: string
  org?: string
  isp?: string
  asn?: string
  hosting?: boolean
  proxy?: boolean
  /** Round-trip of the exit probe that produced these signals. */
  latencyMs?: number
}

const REGION_NAMES: Record<string, string> = {
  US: '美国',
  JP: '日本',
  SG: '新加坡',
  HK: '中国香港',
  TW: '中国台湾',
  KR: '韩国',
  GB: '英国',
  UK: '英国',
  DE: '德国',
  FR: '法国',
  NL: '荷兰',
  CA: '加拿大',
  AU: '澳大利亚',
  RU: '俄罗斯',
  TR: '土耳其',
  IN: '印度',
  MY: '马来西亚',
  TH: '泰国',
  VN: '越南',
  PH: '菲律宾',
  ID: '印度尼西亚',
  BR: '巴西',
  ES: '西班牙',
  IT: '意大利',
  CH: '瑞士',
  SE: '瑞典',
  NO: '挪威',
  FI: '芬兰',
  DK: '丹麦',
  PL: '波兰',
  CZ: '捷克',
  AT: '奥地利',
  BE: '比利时',
  IE: '爱尔兰',
  PT: '葡萄牙',
  GR: '希腊',
  HU: '匈牙利',
  RO: '罗马尼亚',
  UA: '乌克兰',
  IL: '以色列',
  AE: '阿联酋',
  SA: '沙特阿拉伯',
  EG: '埃及',
  ZA: '南非',
  MX: '墨西哥',
  AR: '阿根廷',
  CL: '智利',
  CO: '哥伦比亚',
  PE: '秘鲁',
  NZ: '新西兰',
  CN: '中国',
  MO: '中国澳门',
  ZZ: '未知地区'
}

const COUNTRY_NAME_BY_CODE = new Intl.DisplayNames(['zh-CN'], { type: 'region' })

export function countryNameFromCode(code: string): string {
  const upper = code.trim().toUpperCase()
  if (!upper) {
    return '未知地区'
  }
  const mapped = REGION_NAMES[upper]
  if (mapped) {
    return mapped
  }
  try {
    const display = COUNTRY_NAME_BY_CODE.of(upper)
    if (display && display !== upper) {
      return display
    }
  } catch {
    // Fall back to the raw code for non-region codes.
  }
  return upper
}

export function countryNameByCode(code: string): string {
  return countryNameFromCode(code)
}

const CLOUD_ORG_PATTERN =
  /amazon|aws|google|gcp|microsoft|azure|oracle|alibaba|aliyun|tencent|digitalocean|linode|vultr|hetzner|ovh|cloudflare|m247|leaseweb|contabo|choopa|datacamp|packet|scaleway/i
const RESIDENTIAL_PATTERN =
  /comcast|verizon|at&t|spectrum|charter|bt group|deutsche telekom|ntt|kddi|softbank|virgin media|rogers|telstra/i

export function classifyExitKind(signals: EgressSignals): NetworkExitKind {
  const org = `${signals.org ?? ''} ${signals.isp ?? ''}`.trim()
  if (RESIDENTIAL_PATTERN.test(org)) {
    return 'native-residential'
  }
  if (CLOUD_ORG_PATTERN.test(org)) {
    return 'datacenter'
  }
  if (typeof signals.hosting === 'boolean') {
    return signals.hosting ? 'datacenter' : 'native-residential'
  }
  if (signals.proxy === true) {
    return 'datacenter'
  }
  if (signals.proxy === false) {
    return /broadband|cable|fiber|cellular|telecom|mobile|communications/i.test(org)
      ? 'native-residential'
      : 'unknown'
  }
  return 'unknown'
}

export function exitKindLabel(kind: NetworkExitKind): string {
  switch (kind) {
    case 'native-residential':
      return '原生住宅'
    case 'dual-isp':
      return '双 ISP'
    case 'datacenter':
      return '机房'
    default:
      return '未知类型'
  }
}

const GRADE_SCORE: Record<NetworkEgressGrade, number> = { A: 4, B: 3, C: 2, D: 1 }

export function gradeExit(kind: NetworkExitKind, signals: EgressSignals): NetworkEgressGrade {
  if (!signals.ip || !signals.countryCode) {
    return 'D'
  }
  switch (kind) {
    case 'native-residential':
      return 'A'
    case 'dual-isp':
      return 'B'
    case 'datacenter':
      return 'C'
    default:
      return 'C'
  }
}

export function buildNetworkEgress(signals: EgressSignals): NetworkEgress | null {
  const ip = signals.ip?.trim()
  const countryCode = signals.countryCode?.trim().toUpperCase()
  if (!ip || !countryCode || !/^[A-Z]{2}$/.test(countryCode)) {
    return null
  }
  const normalized: EgressSignals = { ...signals, ip, countryCode }
  const kind = classifyExitKind(normalized)
  const providedName = signals.countryName?.trim()
  const city = signals.city?.trim()
  const region = signals.region?.trim()
  const org = signals.org?.trim()
  const isp = signals.isp?.trim()
  const asn = signals.asn?.trim()
  return {
    ip,
    countryCode,
    countryName:
      providedName && /[\u4e00-\u9fff]/.test(providedName)
        ? providedName
        : countryNameFromCode(countryCode),
    ipTypeLabel: exitKindLabel(kind),
    grade: gradeExit(kind, normalized),
    ...(city ? { city } : {}),
    ...(region ? { region } : {}),
    ...(org ? { org } : {}),
    ...(isp ? { isp } : {}),
    ...(asn ? { asn } : {}),
    ...(typeof signals.latencyMs === 'number' && Number.isFinite(signals.latencyMs)
      ? { probeLatencyMs: Math.max(0, Math.round(signals.latencyMs)) }
      : {})
  }
}

export function gradeRank(grade: NetworkEgressGrade | undefined): number {
  return grade ? GRADE_SCORE[grade] : 1
}
