import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import { plainBlockReasonMessage } from './claude-proxy-blocked-log'
import type { NetworkService } from './network-service'
import type { NetworkSettingsStore } from './network-settings-store'

/** "No strict proxy, no Claude": on once strict proxy has been used, until the user lifts it. */
export class ClaudeStrictProxyRule {
  constructor(
    private readonly settings: NetworkSettingsStore,
    private readonly network: Pick<
      NetworkService,
      'strictRoutingActive' | 'channelProxyUrl' | 'disconnectExternalConnections'
    >,
    private readonly onChanged: () => void
  ) {}

  get required(): boolean {
    return this.settings.claudeRequiresStrictProxy
  }

  get missing(): boolean {
    return this.required && !this.network.strictRoutingActive
  }

  /** Where a `claude` typed into a terminal must go, or undefined when it may use any route. */
  get requiredEndpoint(): string | undefined {
    // The fallback refuses connections, so Claude fails instead of dialing directly.
    return this.required
      ? (this.network.channelProxyUrl('claude') ?? 'http://127.0.0.1:1')
      : undefined
  }

  assertMet(): void {
    if (this.missing) {
      throw new TavroShieldBlockedError(
        'SHIELD_NO_PROXY_CONFIGURED',
        plainBlockReasonMessage('strict-proxy-off')
      )
    }
  }

  async setRequired(required: boolean): Promise<void> {
    await this.settings.setClaudeRequiresStrictProxy(required)
    if (this.missing) {
      this.network.disconnectExternalConnections('PROXY_ROUTE_CHANGED')
    }
    this.onChanged()
  }
}
