import type { ClaudeRuntimeAuthPreparation } from '../../claude-accounts/runtime-auth/runtime-auth-types'
import { applyClaudeEnvPatch } from '../../claude-accounts/runtime-auth/environment'
import { readShellStartupEnvVar } from '../../pty/shell-startup/shell-startup-env'
import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import { managedClaudeEnvironment } from '../../network/managed/claude-network-environment'
import {
  processEnvWithoutAgentSession,
  stripInheritedAgentSessionEnv
} from '../../../shared/agent-launch/startup/parent-agent-session-env'
import { getActiveGrokAuthHome } from '../../grok-accounts/active-home'

export type CommitMessageAgentEnvironmentResolvers = {
  prepareForCodexLaunch?: (
    target?: CommitMessageAgentRuntimeTarget
  ) => string | null | Promise<string | null>
  prepareForClaudeLaunch?: (
    target?: CommitMessageAgentRuntimeTarget
  ) => Promise<ClaudeRuntimeAuthPreparation>
  /** The login-shell base env chats start from; a host-only source, never used for WSL. */
  resolveBaseEnvironment?: () => Promise<Record<string, string>>
}

export type CommitMessageAgentRuntimeTarget = {
  runtime?: 'host' | 'wsl'
  wslDistro?: string | null
}

function cloneProcessEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(processEnvWithoutAgentSession())) {
    if (value !== undefined) {
      env[key] = value
    }
  }
  return env
}

// System-default routing strips only Tavro-marked inherited CODEX_HOME overlays; preserve user overrides.
function withoutTavroCodexHomeOverride(base: Record<string, string>): Record<string, string> {
  const env = { ...base }
  if (env.TAVRO_CODEX_HOME && env.CODEX_HOME === env.TAVRO_CODEX_HOME) {
    delete env.CODEX_HOME
  }
  delete env.TAVRO_CODEX_HOME
  return env
}

function readInheritedOrShellEnvVar(
  name: string,
  sourceName: string | undefined,
  base: Record<string, string> | undefined
): string | undefined {
  // Prefer saved overlay source, then chat login-shell base, over inherited Tavro values.
  return (
    (sourceName ? process.env[sourceName] : undefined) ??
    base?.[name] ??
    process.env[name] ??
    readShellStartupEnvVar(name, process.env.HOME, process.env.SHELL)
  )
}

async function prepareShellConfigDirEnv(
  agentId: string,
  base: Record<string, string> | undefined
): Promise<{ ok: true; env?: NodeJS.ProcessEnv } | null> {
  const configVar =
    agentId === 'opencode' || agentId === 'opencode2'
      ? 'OPENCODE_CONFIG_DIR'
      : agentId === 'pi' || agentId === 'omp'
        ? 'PI_CODING_AGENT_DIR'
        : agentId === 'grok'
          ? 'GROK_HOME'
          : null
  if (!configVar) {
    return null
  }
  if (agentId === 'grok') {
    const activeHome = await getActiveGrokAuthHome()
    if (activeHome) {
      return { ok: true, env: { ...(base ?? cloneProcessEnv()), GROK_HOME: activeHome } }
    }
  }
  // Pi/OMP share a binary config var but need distinct source shadows or nested legacy overlays restore the wrong agent directory.
  const sourceVar =
    agentId === 'opencode' || agentId === 'opencode2'
      ? 'TAVRO_OPENCODE_SOURCE_CONFIG_DIR'
      : agentId === 'pi'
        ? 'TAVRO_PI_SOURCE_AGENT_DIR'
        : agentId === 'omp'
          ? 'TAVRO_OMP_SOURCE_AGENT_DIR'
          : undefined

  const value = readInheritedOrShellEnvVar(configVar, sourceVar, base)
  if (!value) {
    return base ? { ok: true, env: base } : { ok: true }
  }

  // Recover GUI-missing auth/config exports while preferring original sources over nested PTY overlays.
  return { ok: true, env: { ...(base ?? cloneProcessEnv()), [configVar]: value } }
}

async function resolveHostBaseEnv(
  resolvers: CommitMessageAgentEnvironmentResolvers | undefined
): Promise<Record<string, string> | undefined> {
  if (!resolvers?.resolveBaseEnvironment) {
    return undefined
  }
  try {
    return { ...(await resolvers.resolveBaseEnvironment()) }
  } catch (error) {
    console.error('[commit-message] Failed to resolve the login-shell environment:', error)
    return undefined
  }
}

export async function prepareLocalCommitMessageAgentEnv(
  agentId: string,
  resolvers: CommitMessageAgentEnvironmentResolvers | undefined,
  target?: CommitMessageAgentRuntimeTarget,
  cwd?: string
): Promise<{ ok: true; env?: NodeJS.ProcessEnv } | { ok: false; error: string }> {
  // Host agents need shell proxies/tokens; WSL resolves them in the guest.
  const hostBase = target?.runtime === 'wsl' ? undefined : await resolveHostBaseEnv(resolvers)
  // Shell-config agents short-circuit below; never put a Codex/Claude-style resolver agent on this path.
  const shellConfigEnv =
    target?.runtime === 'wsl' ? null : await prepareShellConfigDirEnv(agentId, hostBase)
  if (shellConfigEnv) {
    return shellConfigEnv
  }
  if (!resolvers && agentId !== 'claude') {
    return { ok: true }
  }
  const base = hostBase ?? cloneProcessEnv()
  stripInheritedAgentSessionEnv(base)
  try {
    if (agentId === 'codex' && resolvers?.prepareForCodexLaunch) {
      const codexHomePath = await resolvers.prepareForCodexLaunch(target)
      const wslCodexHome = codexHomePath ? parseWslUncPath(codexHomePath) : null
      if (target?.runtime === 'wsl') {
        const codexHomeForTarget = wslCodexHome?.linuxPath ?? null
        // Fallback still strips Tavro overlays so system-default WSL cannot inherit managed CODEX_HOME.
        return {
          ok: true,
          env: codexHomeForTarget
            ? { ...withoutTavroCodexHomeOverride(base), CODEX_HOME: codexHomeForTarget }
            : withoutTavroCodexHomeOverride(base)
        }
      }
      if (codexHomePath && wslCodexHome) {
        // Host-binary generation cannot use a guest managed home without wsl.exe routing.
        return hostBase ? { ok: true, env: hostBase } : { ok: true }
      }
      return {
        ok: true,
        env: codexHomePath
          ? { ...base, CODEX_HOME: codexHomePath }
          : withoutTavroCodexHomeOverride(base)
      }
    }

    if (agentId === 'claude') {
      const preparation = await resolvers?.prepareForClaudeLaunch?.(target)
      const env = preparation ? applyClaudeEnvPatch(base, preparation.envPatch) : base
      return {
        ok: true,
        env: await managedClaudeEnvironment(env, { cwd, remote: target?.runtime === 'wsl' })
      }
    }
  } catch (error) {
    console.error('[commit-message] Failed to prepare agent environment:', error)
    return {
      ok: false,
      error: 'Failed to prepare the selected agent account for commit message generation.'
    }
  }

  return hostBase || agentId === 'claude' ? { ok: true, env: base } : { ok: true }
}
