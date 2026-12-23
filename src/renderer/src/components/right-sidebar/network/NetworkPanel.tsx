import {
  ManagedNetworkConnections,
  type GetNetworkConnections
} from '@/components/settings/advanced/network/ManagedNetworkConnections'
import type { NetworkConnectionDraft } from '@/components/settings/advanced/network/NetworkConnectionRow'
import { useTranslate } from '@/i18n/use-translate'
import { useNetworkConnectionDraft } from './use-network-connection-draft'
import { NetworkMonitorPanel } from './monitor/NetworkMonitorPanel'

export default function NetworkPanel(): React.JSX.Element {
  const api = window.api.settings.managedNetwork
  const onAskAI = useNetworkConnectionDraft()
  return <NetworkPanelContent getConnections={api?.connections} onAskAI={onAskAI} />
}

export function NetworkPanelContent({
  getConnections,
  onAskAI
}: {
  getConnections?: GetNetworkConnections
  onAskAI?: NetworkConnectionDraft
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-labelledby="network-panel-title">
      <header className="flex h-9 shrink-0 items-center border-b border-border px-3">
        <h2 id="network-panel-title" className="text-xs font-medium">
          {t('components.rightSidebar.network.tabTitle', '网络')}
        </h2>
      </header>
      <NetworkMonitorPanel visible />
      <details className="shrink-0 border-t border-border px-3 py-2">
        <summary className="cursor-pointer text-2xs text-muted-foreground hover:text-foreground">
          {t('components.rightSidebar.network.advancedRouting', '高级网络路由')}
        </summary>
        {getConnections ? (
          <ManagedNetworkConnections
            getConnections={getConnections}
            appearance="sidebar"
            onAskAI={onAskAI}
          />
        ) : (
          <p className="px-3 py-2 text-xs text-muted-foreground">
            {t(
              'settings.managedNetwork.desktopOnly',
              'Managed network controls are available in the desktop app.'
            )}
          </p>
        )}
      </details>
    </section>
  )
}
