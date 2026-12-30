import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { structuredAgentRuntimeMetadata } from '../../agent-session/installation/structured-agent-runtime-metadata'
import { getProfileUserDataPath } from '../../../tavro-profiles/profile-storage-paths'
import { resolveHostStructuredAgentLaunchEnvironment } from '../../agent-session/launch/structured-agent-launch-support'
import { agentWorkspaceTrustDecisionForWorkspace } from '../../../agent-launch/trust/agent-workspace-trust-spawn'
import { TavroRuntimeWithStructuredSessionCliWriterHost } from './structured-session-cli-writer-host'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { StructuredAgentAccountHomeServices } from '../../agent-session/installation/structured-agent-runtime-registration-types'
import { getManagedNetworkIfConfigured } from '../../../network/managed/network-desktop'
import { claudeAccountsHaveOwnExits } from '../../../network/managed/managed-network-routing'
import { chatOwnAccountHome } from '../../../cc-switch/chat-own-account-home'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { ccSwitchSubscriptionHome } from '../../../cc-switch/cc-switch-subscription-home'

export abstract class TavroRuntimeWithStructuredSessionAccountHome extends TavroRuntimeWithStructuredSessionCliWriterHost {
  /** Resolve account home through this host's agent registration; null means unregistered and create refuses. */
  protected structuredAgentAccountHomeResolver(
    agent: StructuredAgentId,
    worktree: string,
    purpose: 'launch' | 'read' | 'identity' | 'catalog',
    hostLaunchDirectory?: string
  ) {
    const registration = structuredAgentRuntimeMetadata(agent)
    if (!registration) {
      return null
    }
    const services = this.structuredAgentAccountHomeServices()
    return async ({ launchEnv, location }, permissionMode?: string) =>
      registration.resolveAccountHome(
        {
          launchEnv,
          location: location ?? null,
          purpose,
          ...(permissionMode ? { permissionMode } : {}),
          workspacePath:
            purpose === 'launch'
              ? async () =>
                  hostLaunchDirectory ??
                  (await this.resolveRuntimeFileTarget(worktree)).worktree.path
              : null
        },
        services
      )
  }

  private structuredAgentAccountHomeServices(): StructuredAgentAccountHomeServices {
    return {
      getClaudeConfigDirectory: (target) => this.accounts.getClaudeConfigDirectory(target),
      prepareCodexLaunchHome: this.prepareCodexStructuredLaunchFn,
      readCodexLaunchHome: this.resolveCodexStructuredLaunchHomeFn,
      workspaceTrustSettings: () => this.requireStore().getSettings(),
      workspaceTrustRepoDecision: (launchLocation) =>
        launchLocation?.workspaceKind === 'folder'
          ? undefined
          : agentWorkspaceTrustDecisionForWorkspace(
              launchLocation?.workspaceId,
              this.requireStore()
            ),
      // The chat host's own state root (ensureStructuredAgentSessionHost).
      stateDirectory: getProfileUserDataPath(),
      hostLaunchEnvironment: (agent) =>
        resolveHostStructuredAgentLaunchEnvironment(agent, this.requireStore().getSettings()),
      hostSettings: () => this.requireStore().getSettings()
    }
  }

  /** See `chatOwnAccountHome`; `prepare` readies it for a start. */
  chatOwnAccountHome(
    record: AgentSessionRecord,
    prepare = false
  ): Promise<AgentSessionAccountHome | null> {
    const { provider, location } = record
    const settings = this.requireStore().getSettings()
    if (
      provider === 'claude' &&
      claudeAccountsHaveOwnExits(getManagedNetworkIfConfigured()?.settingsSnapshot().settings)
    ) {
      // Requests leave through the selected account's proxy, so no other account may send any.
      return Promise.resolve(null)
    }
    return chatOwnAccountHome(
      record,
      settings,
      async () => {
        const read = this.structuredAgentAccountHomeResolver(provider, '', 'identity')
        const launchEnv = this.structuredAgentLaunchEnv(provider, settings)
        return (await read?.({ launchEnv, location })) ?? null
      },
      prepare
    )
  }

  /** The account home a start of this chat would launch under now, read without side effects; null
   *  for an agent whose chats keep the account they were created on. `identity` names it before its
   *  folder exists; the default read checks availability. */
  async resolveStructuredAgentLaunchAccountHome(
    record: AgentSessionRecord,
    purpose: 'read' | 'identity' = 'read'
  ): Promise<AgentSessionAccountHome | null> {
    const subscription = await ccSwitchSubscriptionHome(record, this.requireStore().getSettings())
    if (subscription) {
      return subscription
    }
    const own = await this.chatOwnAccountHome(record)
    if (own) {
      return own
    }
    const { provider, location } = record
    const metadata = structuredAgentRuntimeMetadata(provider)
    // A chat with no conversation yet starts wherever the selection now points (its catalog read).
    const beforeFirstTurn =
      metadata?.followsSelectionBeforeFirstTurn === true && record.providerHandleChain.length === 0
    let home: AgentSessionAccountHome | null = null
    if (metadata?.launchFollowsSelection?.() || beforeFirstTurn) {
      const read = this.structuredAgentAccountHomeResolver(
        provider,
        '',
        beforeFirstTurn ? 'catalog' : purpose
      )
      const launchEnv = this.structuredAgentLaunchEnv(provider, this.requireStore().getSettings())
      home = (await read?.({ launchEnv, location })) ?? null
    }
    const saved = await metadata?.savedAccountHome?.(
      { ...record, accountHome: home ?? record.accountHome },
      this.structuredAgentAccountHomeServices()
    )
    return saved ?? home
  }

  /** The same account, prepared for a start in `launchDirectory` as a create prepares it. */
  async prepareStructuredAgentLaunchAccountHome(
    record: AgentSessionRecord,
    launchDirectory: string
  ): Promise<AgentSessionAccountHome | null> {
    const subscription = await ccSwitchSubscriptionHome(
      record,
      this.requireStore().getSettings(),
      true
    )
    if (subscription) {
      return subscription
    }
    const own = await this.chatOwnAccountHome(record, true)
    if (own) {
      return own
    }
    const { provider, location } = record
    if (!structuredAgentRuntimeMetadata(provider)?.launchFollowsSelection?.()) {
      return null
    }
    const prepare = this.structuredAgentAccountHomeResolver(provider, '', 'launch', launchDirectory)
    await this.accounts.prepareHostAgentLaunch(provider)
    const launchEnv = this.structuredAgentLaunchEnv(provider, this.requireStore().getSettings())
    return (await prepare?.({ launchEnv, location })) ?? null
  }
}
