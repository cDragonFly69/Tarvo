import { useState } from 'react'
import {
  DEFAULT_MANAGED_NETWORK_SETTINGS,
  type ManagedNetworkStatus
} from '../../../../shared/network/managed-network'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { ManagedStrictProxyFields } from '../settings/advanced/network/ManagedStrictProxyFields'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { ClaudeProxyBlockNoticeCard } from './ClaudeProxyBlockNoticeCard'

const NOT_PREVIEWED = () => Promise.reject(new Error('Not available in this preview.'))

export const strictProxyOff = defineFixture({
  width: 400,
  interact: async () => setRendererUiLanguage('zh'),
  render: () => (
    <ClaudeProxyBlockNoticeCard
      api={{
        getClaudeProxyGuardState: async () => ({
          blocked: true,
          reason: 'strict-proxy-off',
          proxyEndpoint: null,
          blockedAt: 1,
          recoveredAt: null,
          blockedRequestCount: 1,
          blockedCount: 0,
          recentBlockedRequests: []
        })
      }}
    />
  )
})

function StrictProxySettings(): React.JSX.Element {
  const [status, setStatus] = useState<ManagedNetworkStatus>({
    settings: DEFAULT_MANAGED_NETWORK_SETTINGS,
    revision: 1,
    protectionActive: false,
    claudeRequiresStrictProxy: true
  })
  return (
    <div className="space-y-3 bg-background p-6 text-foreground">
      <ManagedStrictProxyFields
        api={{
          get: async () => status,
          save: async () => status,
          requireClaudeStrictProxy: async (claudeRequiresStrictProxy) => ({
            ...status,
            claudeRequiresStrictProxy
          }),
          healthCheck: NOT_PREVIEWED,
          probeProxy: NOT_PREVIEWED,
          connections: NOT_PREVIEWED
        }}
        draft={status.settings}
        status={status}
        onChange={(next) =>
          setStatus((current) => ({ ...current, settings: { ...current.settings, ...next } }))
        }
        onStatus={setStatus}
        onError={() => {}}
      />
    </div>
  )
}

export const strictProxySettings = defineFixture({
  width: 640,
  interact: async () => setRendererUiLanguage('zh'),
  render: () => <StrictProxySettings />
})
