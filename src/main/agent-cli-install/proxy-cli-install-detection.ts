import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { ProxyCliInstallAgent } from '../../shared/network/proxy-cli-install'
import {
  findOwnAgentCli,
  type AgentCliUpdateSettings,
  type OwnAgentCli
} from '../agent-cli-update/agent-cli-own-install'
import { readCachedAgentCliVersion } from '../agent-cli-update/agent-cli-version-cache'
import { resolveHostStructuredAgentLaunchEnvironment } from '../runtime/agent-session/launch/structured-agent-launch-support'

export type EntryDetection = {
  installed: boolean
  installedVersion: string | null
  program: string | null
}

export type ProxyCliInstallDetectionDeps = {
  findCli?: (
    agent: ProxyCliInstallAgent,
    settings: AgentCliUpdateSettings & GlobalSettings
  ) => Promise<OwnAgentCli | null>
  readVersion?: (
    agent: ProxyCliInstallAgent,
    cli: OwnAgentCli,
    recheck: boolean
  ) => Promise<string | null>
  resolveBaseEnv?: (
    agent: ProxyCliInstallAgent,
    settings: AgentCliUpdateSettings & GlobalSettings
  ) => Promise<Record<string, string>>
}

export async function detectProxyCliInstallEntry(
  agent: ProxyCliInstallAgent,
  settings: AgentCliUpdateSettings & GlobalSettings,
  recheck: boolean,
  deps: ProxyCliInstallDetectionDeps
): Promise<EntryDetection> {
  const findCli = deps.findCli ?? ((target, current) => findOwnAgentCli(target, current))
  let cli: OwnAgentCli | null
  try {
    cli = await findCli(agent, settings)
  } catch {
    cli = null
  }
  if (!cli) {
    return { installed: false, installedVersion: null, program: null }
  }
  const readVersion =
    deps.readVersion ?? ((target, found, fresh) => readCachedAgentCliVersion(target, found, fresh))
  let installedVersion: string | null = null
  try {
    installedVersion = await readVersion(agent, cli, recheck)
  } catch {
    installedVersion = null
  }
  return { installed: true, installedVersion, program: cli.program }
}

export async function resolveProxyCliInstallBaseEnv(
  agent: ProxyCliInstallAgent,
  settings: AgentCliUpdateSettings & GlobalSettings,
  deps: ProxyCliInstallDetectionDeps
): Promise<Record<string, string>> {
  if (deps.resolveBaseEnv) {
    return await deps.resolveBaseEnv(agent, settings)
  }
  try {
    return await resolveHostStructuredAgentLaunchEnvironment(agent, settings)
  } catch {
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (typeof value === 'string') {
        env[key] = value
      }
    }
    return env
  }
}
