/** 复刻 Muyu main bundle 里的 Windows 时区名 ↔ IANA 映射表（Omn / kmn / Nmn）。 */
import { canonicalizeTimezone } from '../../../shared/muyu/environment-check/country-languages'

const WINDOWS_TIMEZONE_TO_IANA: Record<string, string> = {
  'china standard time': 'Asia/Shanghai',
  'taipei standard time': 'Asia/Taipei',
  'singapore standard time': 'Asia/Singapore',
  'tokyo standard time': 'Asia/Tokyo',
  'korea standard time': 'Asia/Seoul',
  'india standard time': 'Asia/Kolkata',
  'se asia standard time': 'Asia/Bangkok',
  'arabian standard time': 'Asia/Dubai',
  'israel standard time': 'Asia/Jerusalem',
  'russian standard time': 'Europe/Moscow',
  'turkey standard time': 'Europe/Istanbul',
  'gmt standard time': 'Europe/London',
  'w. europe standard time': 'Europe/Berlin',
  'romance standard time': 'Europe/Paris',
  'central europe standard time': 'Europe/Budapest',
  'central european standard time': 'Europe/Warsaw',
  'e. europe standard time': 'Europe/Chisinau',
  'fle standard time': 'Europe/Kyiv',
  'pacific standard time': 'America/Los_Angeles',
  'us mountain standard time': 'America/Phoenix',
  'mountain standard time': 'America/Denver',
  'central standard time': 'America/Chicago',
  'eastern standard time': 'America/New_York',
  'us eastern standard time': 'America/Indiana/Indianapolis',
  'atlantic standard time': 'America/Halifax',
  'alaskan standard time': 'America/Anchorage',
  'hawaiian standard time': 'Pacific/Honolulu',
  'e. south america standard time': 'America/Sao_Paulo',
  'argentina standard time': 'America/Argentina/Buenos_Aires',
  'aus eastern standard time': 'Australia/Sydney',
  'e. australia standard time': 'Australia/Brisbane',
  'cen. australia standard time': 'Australia/Adelaide',
  'w. australia standard time': 'Australia/Perth',
  'new zealand standard time': 'Pacific/Auckland',
  utc: 'UTC'
}

const IANA_TO_WINDOWS_TIMEZONE: Record<string, string> = {
  'asia/taipei': 'Taipei Standard Time',
  'asia/hong_kong': 'Taipei Standard Time',
  'asia/macau': 'Taipei Standard Time',
  'asia/singapore': 'Singapore Standard Time',
  'asia/kuala_lumpur': 'Singapore Standard Time',
  'asia/manila': 'Singapore Standard Time',
  'asia/tokyo': 'Tokyo Standard Time',
  'asia/seoul': 'Korea Standard Time',
  'asia/kolkata': 'India Standard Time',
  'asia/bangkok': 'SE Asia Standard Time',
  'asia/ho_chi_minh': 'SE Asia Standard Time',
  'asia/jakarta': 'SE Asia Standard Time',
  'asia/dubai': 'Arabian Standard Time',
  'asia/jerusalem': 'Israel Standard Time',
  'europe/moscow': 'Russian Standard Time',
  'europe/istanbul': 'Turkey Standard Time',
  'europe/london': 'GMT Standard Time',
  'europe/dublin': 'GMT Standard Time',
  'europe/lisbon': 'GMT Standard Time',
  'europe/berlin': 'W. Europe Standard Time',
  'europe/amsterdam': 'W. Europe Standard Time',
  'europe/zurich': 'W. Europe Standard Time',
  'europe/vienna': 'W. Europe Standard Time',
  'europe/stockholm': 'W. Europe Standard Time',
  'europe/rome': 'W. Europe Standard Time',
  'europe/paris': 'Romance Standard Time',
  'europe/madrid': 'Romance Standard Time',
  'europe/brussels': 'Romance Standard Time',
  'europe/budapest': 'Central Europe Standard Time',
  'europe/prague': 'Central Europe Standard Time',
  'europe/warsaw': 'Central European Standard Time',
  'europe/kyiv': 'FLE Standard Time',
  'europe/helsinki': 'FLE Standard Time',
  'america/los_angeles': 'Pacific Standard Time',
  'america/vancouver': 'Pacific Standard Time',
  'america/tijuana': 'Pacific Standard Time',
  'america/phoenix': 'US Mountain Standard Time',
  'america/denver': 'Mountain Standard Time',
  'america/edmonton': 'Mountain Standard Time',
  'america/chicago': 'Central Standard Time',
  'america/winnipeg': 'Central Standard Time',
  'america/mexico_city': 'Central Standard Time',
  'america/new_york': 'Eastern Standard Time',
  'america/toronto': 'Eastern Standard Time',
  'america/indiana/indianapolis': 'US Eastern Standard Time',
  'america/halifax': 'Atlantic Standard Time',
  'america/anchorage': 'Alaskan Standard Time',
  'pacific/honolulu': 'Hawaiian Standard Time',
  'america/sao_paulo': 'E. South America Standard Time',
  'america/argentina/buenos_aires': 'Argentina Standard Time',
  'australia/sydney': 'AUS Eastern Standard Time',
  'australia/melbourne': 'AUS Eastern Standard Time',
  'australia/brisbane': 'E. Australia Standard Time',
  'australia/adelaide': 'Cen. Australia Standard Time',
  'australia/perth': 'W. Australia Standard Time',
  'pacific/auckland': 'New Zealand Standard Time',
  utc: 'UTC'
}

/** Windows 地区名 → 电话国家码（写入 HKCU\Control Panel\International\Geo\Nation）。 */
export const REGION_TO_NATION_CODE: Record<string, string> = {
  AU: '12',
  BR: '32',
  CA: '39',
  CH: '223',
  DE: '94',
  ES: '217',
  FR: '84',
  GB: '242',
  HK: '104',
  ID: '111',
  IN: '113',
  IT: '118',
  JP: '122',
  KR: '134',
  MO: '151',
  MX: '166',
  MY: '167',
  NL: '176',
  NZ: '183',
  PH: '201',
  SE: '221',
  SG: '215',
  TH: '227',
  TW: '237',
  US: '244',
  VN: '251'
}

/** 英文国家名（geo IP 返回）→ ISO2，用于 DNS 泄漏结果与国家名归一。 */
export const COUNTRY_NAME_TO_ISO2: Record<string, string> = {
  australia: 'AU',
  belarus: 'BY',
  brazil: 'BR',
  canada: 'CA',
  china: 'CN',
  cuba: 'CU',
  france: 'FR',
  germany: 'DE',
  'hong kong': 'HK',
  india: 'IN',
  indonesia: 'ID',
  iran: 'IR',
  italy: 'IT',
  japan: 'JP',
  macao: 'MO',
  macau: 'MO',
  'mainland china': 'CN',
  malaysia: 'MY',
  mexico: 'MX',
  myanmar: 'MM',
  netherlands: 'NL',
  'new zealand': 'NZ',
  'north korea': 'KP',
  "people's republic of china": 'CN',
  philippines: 'PH',
  'republic of korea': 'KR',
  russia: 'RU',
  'russian federation': 'RU',
  singapore: 'SG',
  'south korea': 'KR',
  spain: 'ES',
  sweden: 'SE',
  switzerland: 'CH',
  syria: 'SY',
  taiwan: 'TW',
  thailand: 'TH',
  ukraine: 'UA',
  'united kingdom': 'GB',
  'united states': 'US',
  venezuela: 'VE',
  vietnam: 'VN'
}

export function windowsTimezoneToIana(name: string | null): string | null {
  if (!name) {
    return null
  }
  return WINDOWS_TIMEZONE_TO_IANA[name.trim().toLowerCase()] ?? null
}

export function ianaTimezoneToWindows(name: string | null): string | null {
  if (!name) {
    return null
  }
  return IANA_TO_WINDOWS_TIMEZONE[canonicalizeTimezone(name).toLowerCase()] ?? null
}

export function countryNameToIso2(name: string | null): string | null {
  if (!name) {
    return null
  }
  return COUNTRY_NAME_TO_ISO2[name.trim().toLowerCase()] ?? null
}
