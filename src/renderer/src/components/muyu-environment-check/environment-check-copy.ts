/** 环境检测的展示映射：状态 → 徽标、原因 → 引导文案（与 Muyu i18n 键一一对应）。 */
import type {
  MuyuEnvironmentCheckItem,
  MuyuEnvironmentCheckReason,
  MuyuEnvironmentRoute,
  MuyuEnvironmentSettingsPane
} from '../../../../shared/muyu/environment-check/environment-check-types'

export type EnvironmentBadgeTone = 'ok' | 'warn' | 'neutral' | 'muted'

export function itemStatusTone(item: MuyuEnvironmentCheckItem): EnvironmentBadgeTone {
  if (item.status === 'pass') {
    return 'ok'
  }
  if (item.status === 'warn') {
    return 'warn'
  }
  return 'muted'
}

export function itemLabelKey(item: Pick<MuyuEnvironmentCheckItem, 'id'>): string {
  switch (item.id) {
    case 'proxy-ip':
      return 'muyu.environmentCheck.item.proxyIp'
    case 'ip-stability':
      return 'muyu.environmentCheck.item.ipStability'
    case 'dns-leak':
      return 'muyu.environmentCheck.item.dnsLeak'
    case 'location-services':
      return 'muyu.environmentCheck.item.locationServices'
    case 'timezone':
      return 'muyu.environmentCheck.item.timezone'
    case 'location-match':
      return 'muyu.environmentCheck.item.locationMatch'
    case 'system-language':
      return 'muyu.environmentCheck.item.systemLanguage'
    case 'ai-connectivity':
      return 'muyu.environmentCheck.item.aiConnectivity'
  }
}

export function reasonNoteKey(reason: MuyuEnvironmentCheckReason): string | null {
  switch (reason) {
    case 'mainland-china-and-mismatch':
      return 'muyu.environmentCheck.note.mainlandChinaAndMismatch'
    case 'mainland-china':
      return 'muyu.environmentCheck.note.mainlandChina'
    case 'restricted-region':
      return 'muyu.environmentCheck.note.restrictedRegion'
    case 'datacenter-ip':
      return 'muyu.environmentCheck.note.datacenterIp'
    case 'clock-skew':
      return 'muyu.environmentCheck.note.clockSkew'
    case 'external-claude-desktop':
      return 'muyu.environmentCheck.note.externalClaudeDesktop'
    case 'no-proxy':
      return 'muyu.environmentCheck.note.noProxy'
    case 'ai-region-blocked':
      return 'muyu.environmentCheck.note.aiRegionBlocked'
    case 'ai-unreachable':
      return 'muyu.environmentCheck.note.aiUnreachable'
    case 'ai-dns-leak':
      return 'muyu.environmentCheck.note.aiDnsLeak'
    case 'shell-dotfile-conflict':
      return 'muyu.environmentCheck.note.shellConflict'
    case 'wsl-proxy-bridge':
      return 'muyu.environmentCheck.note.wslBridge'
    case 'mismatch':
      return 'muyu.environmentCheck.note.mismatch'
    case 'dns-mismatch':
      return 'muyu.environmentCheck.note.dnsMismatch'
    case 'rotating-ip':
      return 'muyu.environmentCheck.note.rotatingIp'
    case 'dual-stack-flap':
      return 'muyu.environmentCheck.note.dualStackFlap'
    case 'country-jump':
      return 'muyu.environmentCheck.note.countryJump'
    case 'frequent-ip-change':
      return 'muyu.environmentCheck.note.frequentIpChange'
    default:
      return null
  }
}

export function settingsPaneActionKey(pane: MuyuEnvironmentSettingsPane): string | null {
  switch (pane) {
    case 'network':
      return 'muyu.environmentCheck.action.openNetwork'
    case 'location-services':
      return 'muyu.environmentCheck.action.openLocation'
    case 'timezone':
      return 'muyu.environmentCheck.action.openTimezone'
    case 'region':
      return 'muyu.environmentCheck.action.openRegion'
    case 'language':
      return 'muyu.environmentCheck.action.openLanguage'
  }
}

export function routeLabelKey(route: MuyuEnvironmentRoute): string {
  switch (route.kind) {
    case 'proxy-setting':
      return 'muyu.environmentCheck.routeManual'
    case 'system-proxy':
      return 'muyu.environmentCheck.routeSystem'
    case 'local-proxy':
      return 'muyu.environmentCheck.routeLocal'
    case 'tunnel':
      return 'muyu.environmentCheck.routeTunnel'
    case 'none':
      return route.takeover
        ? 'muyu.environmentCheck.routeNoneBlocked'
        : 'muyu.environmentCheck.routeDirect'
  }
}

export type GuideKey =
  | 'proxyNoProxy'
  | 'proxyMainland'
  | 'proxyRestrictedRegion'
  | 'proxyDatacenterIp'
  | 'proxyUnreachable'
  | 'locationMac'
  | 'locationWin'
  | 'locationLinux'
  | 'locationGeoMismatch'
  | 'clockSkew'
  | 'timezoneAuto'
  | 'timezoneManual'
  | 'regionAuto'
  | 'regionManual'
  | 'languageAuto'
  | 'languageWinTarget'
  | 'languageManual'
  | 'externalClaudeDesktop'
  | 'aiRegionBlocked'
  | 'aiUnreachable'
  | 'proxyDnsMismatch'
  | 'aiDnsLeak'
  | 'dnsUnavailable'
  | 'ipStabilityRotating'
  | 'ipStabilityDualStack'
  | 'ipStabilityCountryJump'
  | 'ipStabilityFrequent'
  | 'ipStabilityUnavailable'

export type GuideContext = {
  platform: string
  timezone: string | null
  region: string | null
  language: string | null
  providers: string
}

/** 与 Muyu 面板相同的"下一步怎么做"选择表。 */
export function guideKeyFor(
  item: MuyuEnvironmentCheckItem,
  context: GuideContext
): GuideKey | null {
  if (item.status === 'pass') {
    return null
  }
  const isMac = context.platform === 'darwin'
  const isWindows = context.platform === 'win32'
  switch (item.id) {
    case 'proxy-ip':
      switch (item.reason) {
        case 'no-proxy':
          return 'proxyNoProxy'
        case 'mainland-china':
          return 'proxyMainland'
        case 'restricted-region':
          return 'proxyRestrictedRegion'
        case 'datacenter-ip':
          return 'proxyDatacenterIp'
        case 'dns-mismatch':
          return 'proxyDnsMismatch'
        default:
          return 'proxyUnreachable'
      }
    case 'ip-stability':
      switch (item.reason) {
        case 'rotating-ip':
          return 'ipStabilityRotating'
        case 'dual-stack-flap':
          return 'ipStabilityDualStack'
        case 'country-jump':
          return 'ipStabilityCountryJump'
        case 'frequent-ip-change':
          return 'ipStabilityFrequent'
        case 'unavailable':
          return 'ipStabilityUnavailable'
        default:
          return null
      }
    case 'dns-leak':
      if (item.reason === 'unavailable') {
        return 'dnsUnavailable'
      }
      if (item.reason === 'dns-mismatch') {
        return 'proxyDnsMismatch'
      }
      return item.reason === 'mainland-china' ? 'aiDnsLeak' : null
    case 'location-services':
      return isMac ? 'locationMac' : isWindows ? 'locationWin' : 'locationLinux'
    case 'timezone':
      if (item.reason === 'clock-skew') {
        return 'clockSkew'
      }
      return item.fixKind === 'auto' ? 'timezoneAuto' : 'timezoneManual'
    case 'location-match':
      if (item.settingsPane === 'location-services') {
        return 'locationGeoMismatch'
      }
      return item.fixKind === 'auto' ? 'regionAuto' : 'regionManual'
    case 'system-language':
      if (item.fixKind === 'auto') {
        return 'languageAuto'
      }
      return isWindows ? 'languageWinTarget' : 'languageManual'
    case 'ai-connectivity':
      switch (item.reason) {
        case 'ai-region-blocked':
          return 'aiRegionBlocked'
        case 'ai-unreachable':
          return 'aiUnreachable'
        case 'ai-dns-leak':
          return 'aiDnsLeak'
        case 'external-claude-desktop':
          return 'externalClaudeDesktop'
        case 'clock-skew':
          return 'clockSkew'
        default:
          return null
      }
  }
}

export function guideInterpolation(context: GuideContext): Record<string, string> {
  return {
    timezone: context.timezone ?? '',
    region: context.region ?? '',
    language: context.language ?? '',
    providers: context.providers
  }
}
