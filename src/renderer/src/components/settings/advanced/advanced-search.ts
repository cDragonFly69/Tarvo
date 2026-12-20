import type { SettingsSearchEntry } from '../search/settings-search'
import { proxySearchTerms, getManagedNetworkSearchEntry } from './network/advanced-network-search'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export const getAdvancedSearchEntry = createLocalizedCatalog(
  () =>
    ({
      http1Compatibility: {
        title: translate(
          'auto.components.settings.advanced.search.11eea3da72',
          'HTTP/1.1 Compatibility'
        ),
        description: translate(
          'auto.components.settings.advanced.search.585f56fae0',
          'Use HTTP/1.1 for Electron networking when HTTP/2 fails behind a proxy.'
        ),
        keywords: [
          ...translateSearchKeyword(
            'auto.components.settings.advanced.search.e04e9db503',
            'advanced'
          ),
          ...translateSearchKeyword(
            'auto.components.settings.advanced.search.2b4d26d11e',
            'networking'
          ),
          ...translateSearchKeyword(
            'auto.components.settings.advanced.search.4d44352eea',
            'network'
          ),
          ...translateSearchKeyword('auto.components.settings.advanced.search.48a1c8f534', 'http'),
          ...translateSearchKeyword('auto.components.settings.advanced.search.4b4ae4345a', 'http2'),
          ...translateSearchKeyword(
            'auto.components.settings.advanced.search.a0f71bd909',
            'http/2'
          ),
          ...translateSearchKeyword('auto.components.settings.advanced.search.f8ff125ebe', 'http1'),
          ...translateSearchKeyword(
            'auto.components.settings.advanced.search.621233008b',
            'http/1.1'
          ),
          ...translateSearchKeyword(
            'auto.components.settings.advanced.search.65bf6af262',
            'compatibility'
          ),
          ...translateSearchKeyword('auto.components.settings.advanced.search.f98a60af11', 'proxy'),
          ...translateSearchKeyword('auto.components.settings.advanced.search.4383251647', 'vpn'),
          ...translateSearchKeyword(
            'auto.components.settings.advanced.search.79e0947e95',
            'support'
          ),
          ...translateSearchKeyword(
            'auto.components.settings.advanced.search.6576fce4d2',
            'troubleshooting'
          ),
          ...translateSearchKeyword(
            'auto.components.settings.advanced.search.e61ed8ab33',
            'updates'
          ),
          ...translateSearchKeyword(
            'auto.components.settings.advanced.search.a7002e1ac4',
            'updater'
          )
        ]
      },
      uninstall: {
        title: translate('settings.uninstall.title', 'Uninstall Tavro'),
        description: translate(
          'settings.uninstall.searchDescription',
          'Remove agent hooks, the tavro command, the tavro serve server and hooks on SSH hosts.'
        ),
        keywords: [
          ...translateSearchKeyword('settings.uninstall.keywords.uninstall', 'uninstall'),
          ...translateSearchKeyword('settings.uninstall.keywords.remove', 'remove'),
          ...translateSearchKeyword('settings.uninstall.keywords.delete', 'delete'),
          ...translateSearchKeyword('settings.uninstall.keywords.cleanup', 'cleanup'),
          ...translateSearchKeyword('settings.uninstall.keywords.hooks', 'hooks')
        ]
      }
    }) satisfies Record<string, SettingsSearchEntry>
)

export const getNetworkProxyPaneSearchEntries = createLocalizedCatalog(
  (): SettingsSearchEntry[] => [
    {
      title: translate('settings.agentProxy.groupTitle', 'Network proxy'),
      description: translate(
        'settings.agentProxy.groupDescription',
        'Configure a corporate or local proxy for AI agents, Tavro requests, and local terminals.'
      ),
      keywords: [
        ...proxySearchTerms(),
        ...translateSearchKeyword('auto.components.settings.general.search.20b711ac9e', 'proxy', {
          aliases: ['http_proxy', 'https_proxy', 'no_proxy', 'socks', 'socks4', 'socks5', 'socks5h']
        }),
        ...translateSearchKeyword('auto.components.settings.general.search.3a73054565', 'bypass'),
        ...translateSearchKeyword('auto.components.settings.general.search.c56cb6f1c2', 'network')
      ]
    },
    getManagedNetworkSearchEntry(),
    {
      title: translate(
        'auto.components.settings.AdvancedNetworkSettingsSection.nodeDistMirrorLabel',
        'Node.js Download Mirror'
      ),
      description: translate(
        'auto.components.settings.AdvancedNetworkSettingsSection.nodeDistMirrorDescription',
        'Optional. A copy of nodejs.org/dist that Tavro uses first when it installs Node on SSH and WSL servers. Each file is still checked against the release Tavro expects.'
      ),
      keywords: [
        ...translateSearchKeyword(
          'auto.components.settings.general.search.nodeDistMirror',
          'mirror',
          { aliases: ['node', 'nodejs', 'download', 'proxy', 'network'] }
        )
      ]
    },
    {
      title: translate('settings.ia.networkProxy.cliInstallTitle', 'Download CLI tools'),
      description: translate(
        'settings.ia.networkProxy.cliInstallDescription',
        'Install agent CLIs inside Tavro. When a manual proxy is set, the download and installer use it directly.'
      ),
      keywords: [
        ...translateSearchKeyword('settings.ia.networkProxy.keywordCli', 'cli'),
        ...translateSearchKeyword('settings.ia.networkProxy.keywordDownload', 'download'),
        ...translateSearchKeyword('settings.ia.networkProxy.keywordInstall', 'install'),
        ...translateSearchKeyword('settings.ia.networkProxy.keywordProxy', 'proxy'),
        ...proxySearchTerms()
      ]
    }
  ]
)

export const getAdvancedPaneSearchEntries = createLocalizedCatalog((): SettingsSearchEntry[] => [
  getAdvancedSearchEntry().http1Compatibility,
  getAdvancedSearchEntry().uninstall
])
