import {
  antigravityChatAuthEnvironment,
  launchAntigravityChatAuth
} from '../../antigravity/antigravity-chat-auth-environment'
import { antigravityAgyTavroAccountHome } from '../../antigravity/antigravity-agy-tavro-home'
import { buildCcSwitchAntigravityLaunch } from '../../cc-switch/cc-switch-antigravity-launch'
import {
  agentSessionAccountHomesEqual,
  type AgentSessionAccountHome
} from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { checkAcpLaunchVersion } from './acp-launch-version'
import { botToolsOffInstruction } from '../../bots/bot-launch-tools'
import { withSessionMcpToolsEnv } from '../../mcp-servers/session-mcp-tools'
import { deliverHostMcpServersBesideConfig } from '../../mcp-servers/session-host-mcp-delivery'
import { acpBotMcpServers } from '../../bots/bot-tools-acp'
import { resolveAcpMcpServerCommands } from './acp-mcp-server'
import { overlayEnvironmentVariables } from '../../../shared/shell/launch/environment-overlay'
import {
  assertStructuredAgentResolutionCurrent,
  resolveAgainAfterRefreshOnMissingProgram
} from '../../native-chat/agent-launch/structured-agent-command-resolution'
// Launch from durable record values for the working directory, pinned account and resume session.
import type { AntigravityChatAuthConfig } from '../../../shared/agent-accounts/antigravity/antigravity-chat-auth-config'
import { agentSessionProviderHandleChainHead } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { agentSessionProviderHandleKey } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { AgentCliInstallationError } from '../../native-chat/agent-launch/agent-cli-installation-error'
import type { StructuredAgentLaunchPartResolver } from '../../runtime/agent-session/launch/structured-agent-launch-composition'
import {
  LEGACY_NATIVE_CHAT_VISUALS_DIR_ENV,
  NATIVE_CHAT_SCRATCH_DIR_ENV,
  withNativeChatVisualsEnv
} from '../../native-chat/conversation-files/native-chat-visuals-delivery'
import type { AcpLaunchSpec } from './acp-launch-contract'
import { acpLaunchSpecForAccount, resolveAcpLaunchCommand } from './acp-launch-command'
import { homeBeforeFirstTurn } from './acp-launch-home-before-first-turn'
import { nothingExchangedOn } from '../../native-chat/agent-session-journal/journal-provider-turn-saved'
import { childEnvironmentView, loadAcpSkillRoots } from './acp-structured-launch-skill-roots'
import { linkedSkillsSection } from '../../native-chat/native-chat-skill-roots'
import { noteManagedServerUse } from '../../node-runtime/managed-runtime-release'
import { acpInstructionsWithVisuals, visualsByInstructions } from './acp-visuals-instructions'
import { withAcpToolFreeFolder } from '../session/acp-tool-free-run'
import { withAgentSystemProxyEnvironment } from '../../network/agent-system-proxy-environment'
import { managedExecutorEnvironment } from '../../network/managed/managed-executor-launch'
import { dshCcSwitchLaunchEnv } from '../../dsh/dsh-cc-switch-launch-env'
import type {
  AcpLaunchInvocation,
  AcpLaunchInvocationDeps,
  AcpLaunchSettings,
  AcpStructuredLaunch,
  AcpStructuredLaunchPartDeps
} from './acp-structured-launch-types'

export { acpProcessEnvironment } from './acp-process-environment'
export type {
  AcpLaunchInvocation,
  AcpLaunchInvocationDeps,
  AcpLaunchSettings,
  AcpStructuredLaunch,
  AcpStructuredLaunchPartDeps
}

/** Resolve chats and probes consistently; optionally refresh once after a missing-program lookup. */
export function resolveAcpLaunchInvocation(
  spec: AcpLaunchSpec,
  accountHome: AgentSessionAccountHome,
  deps: AcpLaunchInvocationDeps
): Promise<AcpLaunchInvocation> {
  return resolveAgainAfterRefreshOnMissingProgram(
    () => readAcpLaunchInvocation(spec, accountHome, deps),
    deps.refreshEnvironmentAfterMiss,
    { env: ({ env }) => env, cwd: deps.resolveWorkingDirectory },
    deps.operation
  )
}

async function readAcpLaunchInvocation(
  agentSpec: AcpLaunchSpec,
  accountHome: AgentSessionAccountHome,
  deps: AcpLaunchInvocationDeps
): Promise<AcpLaunchInvocation> {
  const spec = acpLaunchSpecForAccount(agentSpec, accountHome)
  assertStructuredAgentResolutionCurrent(deps.operation)
  const base = await deps.resolveEnvironment()
  assertStructuredAgentResolutionCurrent(deps.operation)
  const env: Record<string, string> = spec.account.environment(
    accountHome,
    overlayEnvironmentVariables(base, deps.resolveLaunchEnv?.(spec.agent), process.platform)
  )
  const commandSettings = deps.resolveCommandSettings?.()
  const ccSwitchAntigravity = spec.agent === 'antigravity' ? deps.ccSwitchRoute : undefined
  // Tavro's account-type setting reaches only agy run on a home Tavro owns.
  const antigravityChatAuth: AntigravityChatAuthConfig | undefined = ccSwitchAntigravity
    ? { method: 'gemini-api-key' }
    : launchAntigravityChatAuth(spec, commandSettings?.antigravityChatAuth)
  const envToDelete =
    spec.scrubEnvironment?.(env, deps.inheritedEnv ?? process.env, antigravityChatAuth) ?? []
  if (ccSwitchAntigravity) {
    const ccSwitchLaunch = await (
      deps.buildCcSwitchAntigravityLaunch ?? buildCcSwitchAntigravityLaunch
    )(ccSwitchAntigravity)
    assertStructuredAgentResolutionCurrent(deps.operation)
    Object.assign(env, ccSwitchLaunch.env)
  } else if (antigravityChatAuth) {
    Object.assign(env, await antigravityChatAuthEnvironment(antigravityChatAuth, env))
  }
  let dshApiKeyEnv: string | undefined
  if (spec.agent === 'dsh' && deps.ccSwitchRoute?.route.app === 'dsh') {
    const dshLaunch = await dshCcSwitchLaunchEnv(deps.ccSwitchRoute)
    Object.assign(env, dshLaunch.env)
    dshApiKeyEnv = dshLaunch.apiKeyEnv
  }
  Object.assign(env, spec.env)
  Object.assign(env, await withAgentSystemProxyEnvironment(spec.agent, env, deps))
  const managedEnv = managedExecutorEnvironment(env)
  for (const key of Object.keys(env)) {
    if (!(key in managedEnv)) {
      delete env[key]
    }
  }
  Object.assign(env, managedEnv)
  assertStructuredAgentResolutionCurrent(deps.operation)
  const invocation = await resolveAcpLaunchCommand(spec, env, { ...deps, commandSettings })
  assertStructuredAgentResolutionCurrent(deps.operation)
  return {
    ...invocation,
    env: { ...env, ...invocation.env },
    envToDelete,
    spec,
    ...(antigravityChatAuth ? { antigravityChatAuth } : {}),
    ...(dshApiKeyEnv ? { dshApiKeyEnv } : {})
  }
}

export function acpStructuredLaunchPart(
  agentSpec: AcpLaunchSpec,
  deps: AcpStructuredLaunchPartDeps
): StructuredAgentLaunchPartResolver<AcpStructuredLaunch> {
  return withAcpToolFreeFolder(deps, async (basis, identity) => {
    const { record } = basis
    const ccSwitchAntigravityHome =
      agentSpec.agent === 'antigravity' && record.ccSwitch
        ? antigravityAgyTavroAccountHome(deps.dataDirectory)
        : null
    const movedHome = ccSwitchAntigravityHome
      ? agentSessionAccountHomesEqual(ccSwitchAntigravityHome, record.accountHome)
        ? null
        : ccSwitchAntigravityHome
      : await homeBeforeFirstTurn(agentSpec, record, basis, deps.dataDirectory)
    const accountHome = movedHome ?? record.accountHome
    const {
      env,
      envToDelete,
      command,
      prefixArgs,
      spec,
      antigravityChatAuth,
      version,
      dshApiKeyEnv
    } = await resolveAcpLaunchInvocation(agentSpec, accountHome, {
      resolveEnvironment: basis.baseEnvironment,
      resolveLaunchEnv: () => basis.launchEnv(),
      resolveCommandSettings: basis.commandSettings,
      refreshEnvironmentAfterMiss: basis.refreshAfterMissingProgram,
      resolveWorkingDirectory: basis.launchDirectory,
      ...(deps.resolveCommand ? { resolveCommand: deps.resolveCommand } : {}),
      ...(deps.homePath ? { homePath: deps.homePath } : {}),
      ...(deps.inheritedEnv ? { inheritedEnv: deps.inheritedEnv } : {}),
      ...(record.ccSwitch ? { ccSwitchRoute: record.ccSwitch } : {}),
      dataDirectory: deps.dataDirectory
    })
    noteManagedServerUse(spec.agent, spec.managedRuntime, version)
    const cwd = await basis.launchDirectory()
    const visuals = spec.skillRoots || visualsByInstructions(spec) ? await basis.visuals() : null
    const linked = await basis.linkedSkills()
    // Only a folder with skills: these agents read it once, so a later link reaches them as a list.
    const linkedRoot = linked.projects.length > 0 ? linked.root : null
    const roots = [...(visuals ? [visuals.skill] : []), ...(linkedRoot ? [linkedRoot] : [])]
    // PATH may have changed since chat creation.
    const launchVersion = await checkAcpLaunchVersion(
      spec,
      { command, prefixArgs, cwd, env },
      roots.length > 0,
      deps.probeVersion
    )
    if (launchVersion.status === 'tooOld') {
      throw AgentCliInstallationError.tooOld(spec.agent, launchVersion)
    }
    const inherited = deps.inheritedEnv ?? process.env
    const skill = await loadAcpSkillRoots(spec, deps, {
      sessionId: identity.sessionId,
      roots,
      visualsRoot: visuals?.skill ?? null,
      version: launchVersion.version,
      env,
      envToDelete,
      inherited
    })
    const loaded = skill?.loaded ?? []
    const skillLoaded = visuals && loaded.includes(visuals.skill) ? visuals : null
    // A managed release's receipt names its version; other programs answer the check.
    const launchedVersion = version ?? launchVersion.version
    // The agent's own servers, which a same-named server from the host's list leaves running. Like
    // its other tools, a read-only session gets none.
    const ownServers = basis.readOnly
      ? []
      : ((await spec.ownMcpServers?.({
          cwd,
          env: childEnvironmentView(env, inherited, envToDelete),
          version: launchedVersion
        })) ?? [])
    // An agent that ignores a session's servers gets none of the host list's; a bot's own are noted off.
    const tools = await deliverHostMcpServersBesideConfig(basis, spec.agent, {
      env,
      cwd,
      also: ownServers.map((one) => one.name),
      hostOff: !!spec.botToolsOff
    })
    // Why a bot's tools are off for this agent; its chat starts without them and is told so.
    const toolsOff = tools.servers.length > 0 ? spec.botToolsOff : undefined
    const own = await basis.instructions(
      linkedSkillsSection(
        linked.projects,
        linkedRoot && loaded.includes(linkedRoot) ? [] : linked.projects
      )
    )
    const delivered = await acpInstructionsWithVisuals(
      spec,
      deps,
      {
        sessionId: identity.sessionId,
        text: toolsOff ? [own, botToolsOffInstruction(toolsOff)].filter(Boolean).join('\n\n') : own,
        env: childEnvironmentView({ ...env, ...skill?.env }, inherited, envToDelete),
        cwd,
        version: launchVersion.version
      },
      visuals && !skillLoaded ? visuals.skill : null
    )
    const instructions = delivered.launch
    const visualsLoaded = skillLoaded ?? (delivered.visuals ? visuals : null)
    const fullAccess = basis.permissionMode === 'full-access'
    const botServers = toolsOff ? [] : acpBotMcpServers(tools)
    // On a shared name the bot's server wins; the host list's never shares one (above).
    const mcpServers = await resolveAcpMcpServerCommands(
      [
        ...botServers,
        ...ownServers.filter((own) => !botServers.some((bot) => bot.name === own.name))
      ],
      {
        env: childEnvironmentView(env, inherited, envToDelete),
        cwd
      }
    )
    const head = agentSessionProviderHandleChainHead(record.providerHandleChain)
    // A load restores the conversation's own model, and a stale role there would stop the agent
    // before it opens; resumed chats apply their model through the session instead.
    const model = spec.launchesWithModel && !head ? record.options?.model : undefined
    const args = [
      ...spec.args({ fullAccess, pluginDirs: skill?.pluginDirs ?? [], model }),
      ...(skill?.args ?? []),
      ...(instructions?.args ?? [])
    ]
    return {
      launch: {
        spec,
        ...(antigravityChatAuth ? { antigravityChatAuth } : {}),
        command,
        prefixArgs,
        args: [...prefixArgs, ...args],
        fullAccess,
        ...(instructions?.sessionMeta
          ? {
              sessionMeta: instructions.sessionMeta,
              sessionMetaOnReopen: instructions.sessionMetaOnReopen,
              takesSessionMeta: instructions.takesSessionMeta,
              ...(instructions.sessionMetaOptional ? { sessionMetaOptional: true as const } : {})
            }
          : {}),
        ...(instructions?.aroundSessionOpen
          ? { aroundSessionOpen: instructions.aroundSessionOpen }
          : {}),
        ...(instructions?.release ? { release: instructions.release } : {}),
        ...(mcpServers.length > 0 ? { mcpServers } : {}),
        ...(model ? { launchModel: model } : {}),
        ...(launchedVersion ? { version: launchedVersion } : {}),
        ...(movedHome ? { launchedAccountHome: movedHome } : {}),
        ...(dshApiKeyEnv ? { shieldExtraEnvKeys: [dshApiKeyEnv] } : {}),
        resume: head
          ? {
              sessionId: head.handle.nativeId,
              key: agentSessionProviderHandleKey(head.handle),
              mayBeUnsaved: async () =>
                head.origin === 'created' &&
                (await nothingExchangedOn(
                  deps.savedSession,
                  identity.sessionId,
                  head.handle.nativeId
                )),
              lossKeys: record.providerHandleChain.flatMap((link) =>
                link.replaces?.reason === 'restore-failed' ? [link.replaces.key] : []
              )
            }
          : null
      },
      env: withNativeChatVisualsEnv(
        withSessionMcpToolsEnv({ ...env, ...skill?.env, ...instructions?.env }, tools),
        visualsLoaded
      ),
      inheritedEnvToDelete: [
        ...envToDelete,
        // An inherited scratch directory belongs to a different chat.
        ...(visualsLoaded ? [] : [NATIVE_CHAT_SCRATCH_DIR_ENV]),
        LEGACY_NATIVE_CHAT_VISUALS_DIR_ENV
      ]
    }
  })
}
