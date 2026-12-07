/**
 * 复刻自 Muyu `out/shared/muyu/environment-check/country-languages.js`。
 * 国家 → 官方语言表、时区别名与"时区/语言是否与 IP 一致"的判定。
 */
import {
  isMainlandChinaTimezone,
  normalizeCountryCode,
  parseLocaleTag
} from './mainland-china-signals'

const TIMEZONE_ALIASES: Record<string, string> = {
  'etc/utc': 'UTC',
  'etc/gmt': 'UTC',
  gmt: 'UTC',
  'us/pacific': 'America/Los_Angeles',
  'us/mountain': 'America/Denver',
  'us/central': 'America/Chicago',
  'us/eastern': 'America/New_York',
  'us/alaska': 'America/Anchorage',
  'us/hawaii': 'Pacific/Honolulu',
  japan: 'Asia/Tokyo',
  rok: 'Asia/Seoul',
  singapore: 'Asia/Singapore',
  hongkong: 'Asia/Hong_Kong',
  roc: 'Asia/Taipei',
  'asia/calcutta': 'Asia/Kolkata',
  'asia/saigon': 'Asia/Ho_Chi_Minh',
  'asia/katmandu': 'Asia/Kathmandu',
  'asia/rangoon': 'Asia/Yangon',
  'europe/kiev': 'Europe/Kyiv',
  gb: 'Europe/London'
}

const COUNTRY_TIMEZONES: Record<string, string[]> = {
  US: [
    'America/New_York',
    'America/Detroit',
    'America/Kentucky/Louisville',
    'America/Kentucky/Monticello',
    'America/Indiana/Indianapolis',
    'America/Chicago',
    'America/Menominee',
    'America/Denver',
    'America/Boise',
    'America/Phoenix',
    'America/Los_Angeles',
    'America/Anchorage',
    'America/Juneau',
    'America/Nome',
    'America/Adak',
    'Pacific/Honolulu'
  ],
  CA: [
    'America/St_Johns',
    'America/Halifax',
    'America/Moncton',
    'America/Toronto',
    'America/Winnipeg',
    'America/Regina',
    'America/Edmonton',
    'America/Whitehorse',
    'America/Vancouver'
  ],
  AU: [
    'Australia/Sydney',
    'Australia/Melbourne',
    'Australia/Brisbane',
    'Australia/Adelaide',
    'Australia/Darwin',
    'Australia/Perth',
    'Australia/Hobart'
  ],
  BR: [
    'America/Sao_Paulo',
    'America/Bahia',
    'America/Fortaleza',
    'America/Manaus',
    'America/Cuiaba'
  ],
  MX: [
    'America/Mexico_City',
    'America/Cancun',
    'America/Monterrey',
    'America/Chihuahua',
    'America/Tijuana'
  ],
  DE: ['Europe/Berlin', 'Europe/Busingen'],
  HK: ['Asia/Hong_Kong', 'Asia/Taipei', 'Asia/Singapore'],
  MO: ['Asia/Macau', 'Asia/Taipei', 'Asia/Singapore']
}

const COUNTRY_OFFICIAL_LANGUAGES: Record<string, string[]> = {
  AD: ['ca'],
  AE: ['ar'],
  AF: ['ps', 'fa'],
  AL: ['sq'],
  AM: ['hy'],
  AR: ['es'],
  AT: ['de'],
  AU: ['en'],
  AZ: ['az'],
  BA: ['bs', 'hr', 'sr'],
  BD: ['bn'],
  BE: ['nl', 'fr', 'de'],
  BG: ['bg'],
  BH: ['ar'],
  BN: ['ms'],
  BO: ['es'],
  BR: ['pt'],
  BY: ['be', 'ru'],
  CA: ['en', 'fr'],
  CH: ['de', 'fr', 'it', 'rm'],
  CL: ['es'],
  CN: ['zh'],
  CO: ['es'],
  CR: ['es'],
  CY: ['el', 'tr'],
  CZ: ['cs'],
  DE: ['de'],
  DK: ['da'],
  DO: ['es'],
  DZ: ['ar'],
  EC: ['es'],
  EE: ['et'],
  EG: ['ar'],
  ES: ['es', 'ca', 'eu', 'gl'],
  ET: ['am'],
  FI: ['fi', 'sv'],
  FR: ['fr'],
  GB: ['en'],
  GE: ['ka'],
  GH: ['en'],
  GR: ['el'],
  GT: ['es'],
  HK: ['zh', 'en'],
  HN: ['es'],
  HR: ['hr'],
  HU: ['hu'],
  ID: ['id'],
  IE: ['en', 'ga'],
  IL: ['he', 'ar'],
  IN: ['hi', 'en'],
  IQ: ['ar', 'ku'],
  IR: ['fa'],
  IS: ['is'],
  IT: ['it'],
  JM: ['en'],
  JO: ['ar'],
  JP: ['ja'],
  KE: ['en', 'sw'],
  KG: ['ky', 'ru'],
  KH: ['km'],
  KR: ['ko'],
  KW: ['ar'],
  KZ: ['kk', 'ru'],
  LA: ['lo'],
  LB: ['ar'],
  LI: ['de'],
  LK: ['si', 'ta'],
  LT: ['lt'],
  LU: ['lb', 'fr', 'de'],
  LV: ['lv'],
  MA: ['ar'],
  MC: ['fr'],
  MD: ['ro'],
  ME: ['sr'],
  MK: ['mk'],
  MM: ['my'],
  MN: ['mn'],
  MO: ['zh', 'pt'],
  MT: ['mt', 'en'],
  MX: ['es'],
  MY: ['ms', 'en', 'zh', 'ta'],
  NG: ['en'],
  NI: ['es'],
  NL: ['nl'],
  NO: ['no', 'nb', 'nn'],
  NP: ['ne'],
  NZ: ['en', 'mi'],
  OM: ['ar'],
  PA: ['es'],
  PE: ['es'],
  PH: ['en', 'tl', 'fil'],
  PK: ['ur', 'en'],
  PL: ['pl'],
  PR: ['es', 'en'],
  PT: ['pt'],
  PY: ['es', 'gn'],
  QA: ['ar'],
  RO: ['ro'],
  RS: ['sr'],
  RU: ['ru'],
  SA: ['ar'],
  SE: ['sv'],
  SG: ['en', 'zh', 'ms', 'ta'],
  SI: ['sl'],
  SK: ['sk'],
  TH: ['th'],
  TJ: ['tg'],
  TM: ['tk'],
  TN: ['ar'],
  TR: ['tr'],
  TW: ['zh'],
  TZ: ['sw', 'en'],
  UA: ['uk'],
  US: ['en'],
  UY: ['es'],
  UZ: ['uz'],
  VE: ['es'],
  VN: ['vi'],
  ZA: ['en', 'af', 'zu', 'xh']
}

export function canonicalizeTimezone(timezone: string): string {
  const trimmed = timezone.trim()
  return TIMEZONE_ALIASES[trimmed.toLowerCase()] ?? trimmed
}

export function timezonesMatch(
  localTimezone: string,
  localUtcOffsetMinutes: number | null,
  ipTimezone: string,
  ipUtcOffsetMinutes: number | null,
  ipCountryCode: string | null | undefined
): boolean {
  const localCanonical = canonicalizeTimezone(localTimezone)
  const ipCanonical = canonicalizeTimezone(ipTimezone)
  if (localCanonical.toLowerCase() === ipCanonical.toLowerCase()) {
    return true
  }
  if (isMainlandChinaTimezone(localTimezone) || isMainlandChinaTimezone(ipTimezone)) {
    return false
  }
  const country = normalizeCountryCode(ipCountryCode)
  if (country && ipUtcOffsetMinutes !== null && localUtcOffsetMinutes === ipUtcOffsetMinutes) {
    const zones = COUNTRY_TIMEZONES[country]
    if (zones?.includes(localCanonical) && zones.includes(ipCanonical)) {
      return true
    }
  }
  return false
}

export function countryLocalLanguages(
  countryCode: string | null | undefined,
  geoIpLanguages?: string[] | null
): string[] {
  const code = normalizeCountryCode(countryCode)
  const result = new Set<string>(code ? (COUNTRY_OFFICIAL_LANGUAGES[code] ?? []) : [])
  for (const raw of geoIpLanguages ?? []) {
    const parsed = parseLocaleTag(raw)
    if (parsed.language) {
      result.add(parsed.language)
    }
  }
  return [...result]
}

const NORWEGIAN_FAMILY = new Set(['no', 'nb', 'nn'])
const MALAY_FAMILY = new Set(['ms', 'id'])

export function systemLanguageMatchesIp(
  systemLanguageTag: string,
  ipCountryCode: string | null | undefined,
  geoIpLanguages?: string[] | null
): boolean {
  const parsed = parseLocaleTag(systemLanguageTag)
  if (!parsed.language) {
    return false
  }
  const country = normalizeCountryCode(ipCountryCode)
  const expected = countryLocalLanguages(country, geoIpLanguages)
  if (expected.length === 0) {
    return true
  }
  const languageMatches =
    expected.includes(parsed.language) ||
    (NORWEGIAN_FAMILY.has(parsed.language) &&
      expected.some((item) => NORWEGIAN_FAMILY.has(item))) ||
    (MALAY_FAMILY.has(parsed.language) && expected.some((item) => MALAY_FAMILY.has(item)))
  if (!languageMatches) {
    return false
  }
  if (parsed.language === 'zh' && (country === 'TW' || country === 'HK' || country === 'MO')) {
    return !(
      parsed.script === 'Hans' ||
      parsed.region === 'CN' ||
      parsed.region === 'SG' ||
      parsed.region === 'MY'
    )
  }
  if (parsed.language === 'zh' && (country === 'SG' || country === 'MY')) {
    return !(
      parsed.script === 'Hant' ||
      parsed.region === 'TW' ||
      parsed.region === 'HK' ||
      parsed.region === 'MO'
    )
  }
  return true
}
