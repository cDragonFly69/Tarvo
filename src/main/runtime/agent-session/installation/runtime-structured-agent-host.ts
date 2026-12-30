import { resolveClaudeCheckInvocation } from './claude-check-invocation'
import { codexQuotaSnapshotFromRateLimits } from '../../../codex/structured/catalog/codex-quota-reserve-seed'
import { ensureStructuredAgentModelCatalogOwner } from '../model-catalog/structured-agent-model-catalog-wiring'
import type { StructuredAgentModelCatalogDeps } from './structured-agent-runtime-registration-types'
import { resolveStructuredCodexAccountKind } from '../environment/structured-agent-account-home'
import { nativeChatShellEnvironmentPolicy } from '../../../../shared/native-chat/settings/native-chat-shell-environment'
import { claudeStructuredAuthPolicyForSettings } from '../../../claude-accounts/runtime-auth/claude-structured-auth-policy'
import { resolveStructuredAgentCommand } from '../../../native-chat/agent-launch/structured-agent-command-resolution'
import { structuredAgentConfiguredArgs } from '../../../native-chat/agent-launch/structured-agent-configured-args'
import { getProfileUserDataPath } from '../../../tavro-profiles/profile-storage-paths'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import {
  structuredAgentLaunchEnv,
  type StructuredAgentLaunchEnvSettings
} from '../environment/structured-agent-launch-env'
import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { RuntimeWorkspaceCatalog } from '../../workspaces/catalog/workspace-catalog'
import type { TavroRuntimeWithRefreshPtyWorktreeRecordsFromController } from '../../terminal/lifecycle/pty-worktree-refresh'
import type { RuntimeAccountController } from '../environment/runtime-account-controller'
import type { TavroRuntimeWithPruneMobileSessionTabGroupLayout } from '../../session-lifecycle/projection/prune-mobile-session-tab-group-layout'
import type { TavroRuntimeWithGetStructuredAgentSessionCreateSupport } from '../../session-tabs/chat/structured-session-create-support'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { StructuredAgentSessionHostDeps } from '../../../native-chat/agent-session-wire/host/structured-agent-session-host-types'
import { TavroRuntimeWithStartTuiIdleVisibleReadProbe } from '../../terminal/wait/terminal-wait-visible-probe'
import {
  hostShellEnvironment,
  hostShellEnvironmentRevision
} from '../environment/structured-agent-shell-environment'
import { usageLimitAccountSources } from './usage-limit-account-usage'
import { join } from 'node:path'
import { journalDomainDatabasePath } from '../../../native-chat/agent-session-journal/database/journal-host-database'
import { AgentSessionDomainResidentProjection } from '../../../rust-runtime/agent-session-domain-resident-projection'
import type { AgentSessionDomainListRow } from '../records/agent-session-domain-list-types'
import { ProjectContextService } from '../../../project-context/project-context-service'
import { ProjectContextStore } from '../../../project-context/project-context-store'
import { projectContextScope } from '../../../project-context/project-context-scope'
import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { isFloatingWorkspaceId } from '../../../../shared/workspace/identity/floating-workspace-worktree'
import { getLocalProjectWorktreeGitOptions } from '../../../workspaces/execution-host/project-runtime-git-options'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import type { AgentSessionRecordStore } from '../records/agent-session-record-store'
import { botOfHomeWorkspace } from '../../../../shared/bots/bot-homes'

export abstract class RuntimeStructuredAgentHost extends TavroRuntimeWithStartTuiIdleVisibleReadProbe {
  private projectContextService: ProjectContextService | undefined
  private conversationProjection:
    | { databasePath: string; projection: AgentSessionDomainResidentProjection }
    | undefined

  private conversationProjectionForProfile(): AgentSessionDomainResidentProjection {
    const databasePath = journalDomainDatabasePath(getProfileUserDataPath())
    if (this.conversationProjection?.databasePath !== databasePath) {
      this.releaseConversationProjection()
      this.conversationProjection = {
        databasePath,
        projection: new AgentSessionDomainResidentProjection({ databasePath, limit: 500 })
      }
    }
    return this.conversationProjection.projection
  }

  private releaseConversationProjection(): void {
    const current = this.conversationProjection
    this.conversationProjection = undefined
    if (current) {
      void current.projection.dispose().catch((error: unknown) => {
        console.warn('[tavro-rust] disposing session projection failed', error)
      })
    }
  }

  protected conversationProjectionRows(): readonly AgentSessionDomainListRow[] | null {
    return this.conversationProjectionForProfile().rows()
  }

  protected refreshConversationProjection(): Promise<readonly AgentSessionDomainListRow[] | null> {
    return this.conversationProjectionForProfile().refresh()
  }

  protected disposeConversationProjection(): Promise<void> {
    const current = this.conversationProjection
    this.conversationProjection = undefined
    return current ? current.projection.dispose() : Promise.resolve()
  }

  protected structuredAgentSessionDependencies() {
    return {
      ...this.structuredAgentCatalogDependencies(),
      prepareOwnAccountHome: (record: AgentSessionRecord) => this.chatOwnAccountHome(record, true),
      listConversationProjection: () => this.conversationProjectionRows(),
      refreshConversationProjection: () => this.refreshConversationProjection(),
      disposeConversationProjection: () => this.disposeConversationProjection(),
      disposeMailWindow: this.mailOwner?.dispose,
      projectContext: this.projectContext(),
      readCodexCachedQuotaSnapshot: (codexHome: string) => {
        const rateLimits = this.accounts.usageRateLimits()
        if (!rateLimits) {
          return null
        }
        return codexQuotaSnapshotFromRateLimits(
          rateLimits.cachedCodexUsageForHome(
            codexHome,
            this.requireStore().getSettings().codexManagedAccounts
          )
        )
      }
    }
  }

  projectContext() {
    this.projectContextService ??= new ProjectContextService({
      store: new ProjectContextStore(join(getProfileUserDataPath(), 'project-context')),
      resolveSession: async (sessionId) => {
        const record = (await this.openAgentSessionRecordStore()).getRecord(sessionId)
        if (!record || isFloatingWorkspaceId(record.location.workspaceId)) {
          return null
        }
        if (
          botOfHomeWorkspace(this.requireStore().getBots?.() ?? [], record.location.workspaceId)
        ) {
          return null
        }
        if (record.location.executionHostId !== LOCAL_EXECUTION_HOST_ID) {
          throw new Error('Project context must be read on the session execution host.')
        }
        const target = await this.resolveRuntimeFileTarget(`id:${record.location.workspaceId}`)
        if (target.executionHostId !== record.location.executionHostId) {
          throw new Error('Project context workspace host changed.')
        }
        if (
          !this.requireStore()
            .getRepos()
            .some(
              (repo) =>
                repo.id === target.worktree.repoId &&
                getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
            )
        ) {
          return null
        }
        const scope = this.projectContextScope(target.worktree.repoId)
        if (scope.wslDistro !== record.location.wslDistro) {
          throw new Error('Project context workspace execution environment changed.')
        }
        return {
          scope,
          origin: {
            sessionId,
            sessionName: record.conversationName ?? record.provider,
            agent: record.provider,
            workspaceId: record.location.workspaceId,
            worktreePath: target.worktree.path,
            branch: target.worktree.git.branch,
            head: target.worktree.git.head
          }
        }
      },
      warn: (message, error) => console.warn(message, error)
    })
    return this.projectContextService
  }

  projectContextScope(repoId: string) {
    const store = this.requireStore()
    const repos = store.getRepos()
    const matches = repos.filter(
      (repo) => repo.id === repoId && getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
    )
    if (matches.length !== 1) {
      throw new Error('Select a project owned by this runtime to view its context.')
    }
    const repo = matches[0]!
    const distro =
      getLocalProjectWorktreeGitOptions(store, repo).wslDistro ??
      parseWslUncPath(repo.path)?.distro ??
      null
    return projectContextScope(
      repos,
      store.getProjectHostSetups?.() ?? [],
      repoId,
      LOCAL_EXECUTION_HOST_ID,
      distro
    )
  }

  abstract openAgentSessionRecordStore(): Promise<AgentSessionRecordStore>

  /** Apply the host-owning desktop's account overlay to configured agent environment. */
  protected structuredAgentLaunchEnv(
    agent: StructuredAgentId,
    settings: Partial<StructuredAgentLaunchEnvSettings>
  ) {
    return structuredAgentLaunchEnv(agent, settings, this.accounts.hostLaunchEnvFor(agent))
  }

  protected structuredAgentCatalogDependencies(): StructuredAgentModelCatalogDeps {
    return {
      stateDirectory: getProfileUserDataPath(),
      // Resolve plain folder workspaces as well as git worktrees.
      resolveWorkspacePath: async (workspaceId) =>
        (await this.resolveRuntimeFileTarget(`id:${workspaceId}`)).worktree.path,
      resolveClaudeCommand: (options) =>
        resolveStructuredAgentCommand('claude', this.requireStore().getSettings(), options),
      resolveCodexCommand: (options) =>
        resolveStructuredAgentCommand('codex', this.requireStore().getSettings(), options),
      resolveLaunchArgs: (agent) =>
        structuredAgentConfiguredArgs(agent, this.requireStore().getSettings()),
      resolveShellEnvironmentPolicy: () =>
        nativeChatShellEnvironmentPolicy(this.requireStore().getSettings()),
      resolveClaudeAuthPolicy: () =>
        claudeStructuredAuthPolicyForSettings(this.requireStore().getSettings()),
      resolveAgentLaunchEnv: (agent) =>
        isTuiAgent(agent)
          ? this.structuredAgentLaunchEnv(agent, this.requireStore().getSettings())
          : {},
      resolveAgentCommandSettings: () => this.requireStore().getSettings(),
      resolveCodexAccountKind: (home) =>
        resolveStructuredCodexAccountKind(home, this.requireStore().getSettings()),
      resolveAgentAccountHome: (agent) => this.resolveStructuredAgentAccountHome(agent, 'catalog'),
      ...(this.prepareCodexCatalogProbeHomeFn
        ? { prepareCodexCatalogProbeHome: this.prepareCodexCatalogProbeHomeFn }
        : {})
    }
  }

  resolveClaudeCheckInvocation(signal: AbortSignal) {
    return resolveClaudeCheckInvocation(this.structuredAgentCatalogDependencies(), signal)
  }
  async structuredAgentModelCatalog() {
    return (await ensureStructuredAgentModelCatalogOwner(this.structuredAgentCatalogDependencies()))
      .modelCatalog
  }

  /** Read the setting live so turning it off stops every pending automatic continuation. */
  protected usageLimitAutoContinueHostDeps(): StructuredAgentSessionHostDeps['usageLimitAutoContinue'] {
    return {
      isEnabled: () =>
        this.requireStore().getSettings().nativeChatAutoContinueAfterUsageLimit === true,
      subscribe: (changed) => this.requireStore().onSettingsChanged?.(changed) ?? (() => {}),
      isWorkspaceAsleep: (workspaceId) => this.isWorktreeTerminalSleepHeld(workspaceId),
      ...usageLimitAccountSources({
        rateLimits: () => this.accounts.usageRateLimits(),
        settings: () => this.requireStore().getSettings(),
        // The last capture: this runs every sweep pass and must not start a login shell.
        shellEnvironment: () => hostShellEnvironment(true),
        shellEnvironmentRevision: hostShellEnvironmentRevision,
        claudeLaunchEnv: (settings) => this.structuredAgentLaunchEnv('claude', settings)
      })
    }
  }

  protected abstract listResolvedWorktreeSnapshot(
    ...args: Parameters<RuntimeWorkspaceCatalog['listResolvedWorktreeSnapshot']>
  ): ReturnType<RuntimeWorkspaceCatalog['listResolvedWorktreeSnapshot']>

  protected abstract refreshPtyWorktreeRecordsFromController(
    ...args: Parameters<
      TavroRuntimeWithRefreshPtyWorktreeRecordsFromController['refreshPtyWorktreeRecordsFromController']
    >
  ): ReturnType<
    TavroRuntimeWithRefreshPtyWorktreeRecordsFromController['refreshPtyWorktreeRecordsFromController']
  >

  protected abstract isWorktreeTerminalSleepHeld(workspaceId: string): boolean

  abstract notifyFolderWorkspaceChanged(): void

  abstract notifyBranchRenamed(repoId: string): void

  abstract notifyWorktreeFolderRenamed(
    repoId: string,
    oldWorktreeId: string,
    newWorktreeId: string
  ): void

  declare getCommitMessageAgentEnvironmentResolvers: RuntimeAccountController['getCommitMessageAgentEnvironment']

  abstract refreshStructuredConversationTabTitle(
    ...args: Parameters<
      TavroRuntimeWithPruneMobileSessionTabGroupLayout['refreshStructuredConversationTabTitle']
    >
  ): ReturnType<
    TavroRuntimeWithPruneMobileSessionTabGroupLayout['refreshStructuredConversationTabTitle']
  >

  abstract resolveStructuredAgentAccountHome(
    ...args: Parameters<
      TavroRuntimeWithGetStructuredAgentSessionCreateSupport['resolveStructuredAgentAccountHome']
    >
  ): ReturnType<
    TavroRuntimeWithGetStructuredAgentSessionCreateSupport['resolveStructuredAgentAccountHome']
  >

  abstract resolveStructuredAgentLaunchAccountHome(
    ...args: Parameters<
      TavroRuntimeWithGetStructuredAgentSessionCreateSupport['resolveStructuredAgentLaunchAccountHome']
    >
  ): ReturnType<
    TavroRuntimeWithGetStructuredAgentSessionCreateSupport['resolveStructuredAgentLaunchAccountHome']
  >

  abstract chatOwnAccountHome(
    ...args: Parameters<
      TavroRuntimeWithGetStructuredAgentSessionCreateSupport['chatOwnAccountHome']
    >
  ): ReturnType<TavroRuntimeWithGetStructuredAgentSessionCreateSupport['chatOwnAccountHome']>

  abstract prepareStructuredAgentLaunchAccountHome(
    ...args: Parameters<
      TavroRuntimeWithGetStructuredAgentSessionCreateSupport['prepareStructuredAgentLaunchAccountHome']
    >
  ): ReturnType<
    TavroRuntimeWithGetStructuredAgentSessionCreateSupport['prepareStructuredAgentLaunchAccountHome']
  >

  protected abstract assertStructuredChatAcquireAdmissible(
    record: AgentSessionRecord
  ): Promise<void>
}
