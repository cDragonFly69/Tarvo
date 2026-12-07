/**
 * 复刻自 Muyu `out/shared/muyu/environment-check/target-locale.js`。
 * 计算与代理 IP 所在国对齐的非中国大陆 locale / 语言。
 */
import { countryLocalLanguages, systemLanguageMatchesIp } from './country-languages'
import { normalizeCountryCode, parseLocaleTag } from './mainland-china-signals'

export type MuyuTargetLocale = {
  language: string
  country: string
  appleLanguageTag: string
  appleLocale: string
  posixLocale: string
}

export function targetLocaleForCountry(
  countryCode: string | null | undefined,
  geoIpLanguages: string[] | null | undefined,
  currentLanguageTag: string | null | undefined
): MuyuTargetLocale | null {
  const country = normalizeCountryCode(countryCode)
  if (!country) {
    return null
  }
  const expected = countryLocalLanguages(country, geoIpLanguages)
  const currentParsed = parseLocaleTag(currentLanguageTag)
  let language: string
  if (
    currentLanguageTag &&
    currentParsed.language &&
    systemLanguageMatchesIp(currentLanguageTag, country, geoIpLanguages)
  ) {
    language = currentParsed.language
  } else if (currentParsed.language === 'zh' && expected.includes('zh')) {
    language = 'zh'
  } else {
    language = expected[0] ?? 'en'
  }
  if (language === 'zh' && (country === 'TW' || country === 'HK' || country === 'MO')) {
    return {
      language,
      country,
      appleLanguageTag: `zh-Hant-${country}`,
      appleLocale: `zh_${country}`,
      posixLocale: `zh_${country}.UTF-8`
    }
  }
  if (language === 'zh') {
    return {
      language,
      country,
      appleLanguageTag: `zh-Hans-${country}`,
      appleLocale: `zh_${country}`,
      posixLocale: `zh_${country}.UTF-8`
    }
  }
  return {
    language,
    country,
    appleLanguageTag: `${language}-${country}`,
    appleLocale: `${language}_${country}`,
    posixLocale: `${language}_${country}.UTF-8`
  }
}
