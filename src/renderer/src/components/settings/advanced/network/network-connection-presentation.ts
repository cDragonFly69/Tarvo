import type { NetworkEntry } from '../../../../../../shared/network/managed-network'
import type { Translate } from '@/i18n/use-translate'

export function networkSourceLabel(t: Translate, source: NetworkEntry['source']): string {
  switch (source) {
    case 'app':
      return t('settings.managedNetwork.sourceApp', 'Tavro (window)')
    case 'browser':
      return t('settings.managedNetwork.sourceBrowser', 'Tavro browser')
    case 'claude':
      return t('settings.managedNetwork.sourceClaude', 'Claude')
    case 'executor':
      return t('settings.managedNetwork.sourceExecutor', 'Agent')
    case 'system':
      return t('settings.managedNetwork.sourceSystem', 'System')
  }
}

export function networkRouteLabel(t: Translate, entry: NetworkEntry): string {
  if (entry.fromCache) {
    return t('settings.managedNetwork.routeCache', 'Cache')
  }
  switch (entry.route) {
    case 'proxy':
      return t('settings.managedNetwork.routeProxy', 'Proxy')
    case 'direct':
      return t('settings.managedNetwork.routeDirect', 'Direct')
    case 'blocked':
      return t('settings.managedNetwork.routeBlocked', 'Blocked')
    case null:
      return t('settings.managedNetwork.routeUnknownShort', 'Unknown')
  }
}
