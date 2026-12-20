import type { SettingsSearchEntry } from '../../search/settings-search'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../../search/settings-search-keywords'

export const proxySearchTerms = () =>
  translateSearchKeyword('settings.agentProxy.groupTitle', 'Network proxy', {
    aliases: ['network proxy', 'network and proxy', '网络代理', '网络代理设置', '代理']
  })
export const getAdvancedNetworkSearchEntries = createLocalizedCatalog((): SettingsSearchEntry[] => [
  {
    title: translate(
      'auto.components.settings.AdvancedNetworkSettingsSection.c46cdbbd4e',
      'Network'
    ),
    description: translate(
      'auto.components.settings.AdvancedNetworkSettingsSection.823e0f15b1',
      'Proxy URL for Tavro network requests and local terminal children.'
    ),
    keywords: [
      ...translateSearchKeyword('auto.components.settings.general.search.20b711ac9e', 'proxy'),
      ...translateSearchKeyword('auto.components.settings.general.search.8f03d44672', 'http_proxy'),
      ...translateSearchKeyword(
        'auto.components.settings.general.search.b9096a44cf',
        'https_proxy'
      ),
      ...translateSearchKeyword('auto.components.settings.general.search.91a46caafc', 'no_proxy'),
      ...translateSearchKeyword('auto.components.settings.general.search.3a73054565', 'bypass'),
      ...translateSearchKeyword('auto.components.settings.general.search.3566fce83f', 'localhost'),
      ...translateSearchKeyword('auto.components.settings.general.search.c56cb6f1c2', 'network'),
      ...translateSearchKeyword('auto.components.settings.general.search.nodeDistMirror', 'mirror'),
      ...translateSearchKeyword('auto.components.settings.general.search.nodeDistNodejs', 'nodejs'),
      ...proxySearchTerms()
    ]
  }
])

export const getManagedNetworkSearchEntry = createLocalizedCatalog((): SettingsSearchEntry => ({
  title: translate('settings.managedNetwork.title', 'Managed network'),
  description: translate(
    'settings.managedNetwork.description',
    'Strict proxy protection, Claude proxy and connections'
  ),
  keywords: [
    ...translateSearchKeyword('settings.managedNetwork.keywordDns', 'DNS'),
    ...translateSearchKeyword('settings.managedNetwork.keywordIpv6', 'IPv6'),
    ...translateSearchKeyword('auto.components.settings.general.search.91a46caafc', 'no_proxy'),
    ...translateSearchKeyword('settings.managedNetwork.sourceClaude', 'Claude'),
    ...translateSearchKeyword('auto.components.settings.general.search.20b711ac9e', 'proxy'),
    ...translateSearchKeyword('auto.components.settings.general.search.c56cb6f1c2', 'network'),
    ...translateSearchKeyword('settings.managedNetwork.connections', 'Network connections')
  ]
}))
