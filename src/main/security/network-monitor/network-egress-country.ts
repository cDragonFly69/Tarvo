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

const GENERIC_TWO_LETTER_TLDS = new Set([
  'ai',
  'am',
  'ag',
  'bz',
  'cc',
  'cf',
  'co',
  'eu',
  'fm',
  'ga',
  'gg',
  'gq',
  'im',
  'io',
  'ly',
  'me',
  'ml',
  'ms',
  'nu',
  'sh',
  'so',
  'tk',
  'to',
  'tv',
  'vc',
  'ws'
])

const COUNTRY_NAME_BY_CODE = new Intl.DisplayNames(['zh-CN'], { type: 'region' })

export function normalizeTwoLetterCountry(code: string | undefined): string | undefined {
  const upper = code?.trim().toUpperCase()
  if (!upper || !/^[A-Z]{2}$/.test(upper)) {
    return undefined
  }
  return upper === 'UK' ? 'GB' : upper
}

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

export function countryCodeFromCarrierDomain(domain: string | undefined): string | undefined {
  const trimmed = domain?.trim().toLowerCase().replace(/\.+$/, '')
  if (!trimmed || !trimmed.includes('.')) {
    return undefined
  }
  const tld = trimmed.slice(trimmed.lastIndexOf('.') + 1)
  if (!/^[a-z]{2}$/.test(tld) || GENERIC_TWO_LETTER_TLDS.has(tld)) {
    return undefined
  }
  const code = tld === 'uk' ? 'GB' : tld.toUpperCase()
  if (code === 'ZZ') {
    return undefined
  }
  if (REGION_NAMES[code]) {
    return code
  }
  try {
    const display = COUNTRY_NAME_BY_CODE.of(code)
    if (display && display !== code) {
      return code
    }
  } catch {
    return undefined
  }
  return undefined
}
