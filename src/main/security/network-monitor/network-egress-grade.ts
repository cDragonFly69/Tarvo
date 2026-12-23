import type {
  NetworkEgress,
  NetworkEgressGrade,
  NetworkExitKind
} from '../../../shared/security/network-monitor-types'

export type EgressSignals = {
  ip?: string
  countryCode?: string
  org?: string
  isp?: string
  hosting?: boolean
  proxy?: boolean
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
  ZZ: '未知地区'
}

export function countryNameFromCode(code: string): string {
  const upper = code.trim().toUpperCase()
  if (!upper) {
    return '未知地区'
  }
  return REGION_NAMES[upper] ?? upper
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
  return {
    ip,
    countryCode,
    countryName: countryNameFromCode(countryCode),
    ipTypeLabel: exitKindLabel(kind),
    grade: gradeExit(kind, normalized)
  }
}

export function gradeRank(grade: NetworkEgressGrade | undefined): number {
  return grade ? GRADE_SCORE[grade] : 1
}
