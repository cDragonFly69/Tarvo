// Finds and runs updates for the user's own agent CLIs on this host.

import { homedir } from 'node:os'
import {
  isAgentCliUpdateAgent,
  LEGACY_AGENT_CLI_UPDATE_AGENTS,
  type AgentCliInstallSource,
  type AgentCliInventoryEntry,
  type AgentCliUpdate,
  type AgentCliUpdateAgent,
  type AgentCliUpdateCheckResult,
  type AgentCliUpdateRunResult
} from '../../shared/agent-launch/installation/agent-cli-update'
import { compareAppVersions } from '../../shared/app-lifecycle/identity/app-version'
import { isTuiAgentEnabled } from '../../shared/agent-launch/catalog/tui-agent-selection'
import { readAgentCliVersion } from '../agent-launch/preflight/agent-cli-version-probe'
import { agentModelCatalogInputStamp } from '../native-chat/agent-model-catalog/agent-model-catalog-input-stamp'
import { agentModelCatalogStore } from '../native-chat/agent-model-catalog/agent-model-catalog-store'
import {
  findOwnAgentCli,
  type AgentCliUpdateSettings,
  type OwnAgentCli
} from './agent-cli-own-install'
import { latestAgentCliRelease } from './agent-cli-latest-release'
import { readModelsNeedingCliUpdate } from './agent-cli-model-requirements'
import { agentCliUpdateDefinition, type AgentCliUpdatePlan } from './agent-cli-update-agents'
import { checkThroughGate, updateThroughGate } from './agent-cli-update-gate'
import { runAgentCliUpdater, type UpdaterRun } from './agent-cli-updater-process'
import { PrioritySemaphore } from '../../shared/concurrency/priority-semaphore'

// An unread version (e.g. a slow first start) is asked again after this, not on every check.
const UNREAD_RETRY_MS = 10 * 60_000
// Each --version starts a full CLI runtime (often Node); a dozen at once spikes memory and CPU.
const versionReads = new PrioritySemaphore(3)

type CheckedAgentCli = {
  update: AgentCliUpdate | null
  installed: AgentCliInventoryEntry | null
}

const versions = new Map<string, { stamp: string; version: string | null; at: number }>()
const checks = new Map<AgentCliUpdateAgent, Promise<CheckedAgentCli>>()
const runs = new Map<AgentCliUpdateAgent, Promise<AgentCliUpdateRunResult>>()
const finishedListeners = new Set<(agent: AgentCliUpdateAgent) => void>()
// Calls of checkAgentCliUpdates not yet answered, with the agents updated while they were out.
const answering = new Set<{
  agents: readonly AgentCliUpdateAgent[]
  updated: Set<AgentCliUpdateAgent>
}>()

/**
 * Runs --version only when the installed file changed, or when an unread version (any version with
 * `recheck`) is due again. A failed recheck keeps the version it last read.
 */
async function installedVersion(
  agent: AgentCliUpdateAgent,
  cli: OwnAgentCli,
  recheck = false
): Promise<string | null> {
  const input = {
    program: cli.program,
    prefixArgs: cli.version.prefixArgs,
    cwd: homedir(),
    env: cli.version.env
  }
  const stamp = await agentModelCatalogInputStamp({
    command: cli.program,
    cwd: input.cwd,
    env: cli.env
  })
  const { parseVersion } = agentCliUpdateDefinition(agent)
  const known = versions.get(cli.program)
  const unchanged = known?.stamp === stamp
  if (unchanged && ((known.version && !recheck) || Date.now() - known.at < UNREAD_RETRY_MS)) {
    return known.version
  }
  const release = await versionReads.acquire(0)
  let read: Awaited<ReturnType<typeof readAgentCliVersion>>
  try {
    read = parseVersion
      ? await readAgentCliVersion(input, parseVersion)
      : await readAgentCliVersion(input)
  } finally {
    release()
  }
  // Hermes' --version can outlast the probe while it checks for updates itself.
  const version = read.version ?? (unchanged ? known.version : null)
  versions.set(cli.program, { stamp, version, at: Date.now() })
  return version
}

function updatePlan(agent: AgentCliUpdateAgent, cli: OwnAgentCli, version: string) {
  return agentCliUpdateDefinition(agent).plan(version, cli.realPath)
}

function planCommand(cli: OwnAgentCli, plan: AgentCliUpdatePlan): string {
  return plan.runnable ? [cli.command, ...plan.args].join(' ') : plan.command
}

function latestRelease(agent: AgentCliUpdateAgent, installed: string): Promise<string | null> {
  return latestAgentCliRelease(agentCliUpdateDefinition(agent).latest(installed))
}

function detectInstallSource(realPath: string): AgentCliInstallSource {
  const normalized = realPath.replaceAll('\\', '/')
  if (/\/node_modules\//i.test(normalized)) {
    return 'npm'
  }
  if (/\/(Caskroom|Cellar)\//i.test(normalized)) {
    return 'homebrew'
  }
  if (/Microsoft\/WinGet\/Packages\//i.test(normalized)) {
    return 'winget'
  }
  if (/\/(\.local\/bin|\.claude|\.gemini|Applications)\//i.test(normalized)) {
    return 'native'
  }
  return 'other'
}

async function readAgentCliEntry(
  agent: AgentCliUpdateAgent,
  settings: AgentCliUpdateSettings
): Promise<CheckedAgentCli> {
  const cli = await findOwnAgentCli(agent, settings)
  if (!cli) {
    return { update: null, installed: null }
  }
  let version = await installedVersion(agent, cli, false)
  let latest = version ? await latestRelease(agent, version) : null
  let isBehind = Boolean(version && latest && compareAppVersions(version, latest) < 0)
  // A launcher that runs a copy updated elsewhere only looks behind until its version is read again.
  if (isBehind && agentCliUpdateDefinition(agent).updatesOutsideLauncher) {
    version = await installedVersion(agent, cli, true)
    latest = version ? await latestRelease(agent, version) : null
    isBehind = Boolean(version && latest && compareAppVersions(version, latest) < 0)
  }
  if (!version) {
    return { update: null, installed: null }
  }
  const installSource = detectInstallSource(cli.realPath)
  if (!isBehind || !latest) {
    return {
      update: null,
      installed: {
        agent,
        installedVersion: version,
        latestVersion: latest,
        updateAvailable: false,
        installSource,
        program: cli.program
      }
    }
  }
  const plan = updatePlan(agent, cli, version)
  const command = planCommand(cli, plan)
  const models = await readModelsNeedingCliUpdate(agent, version, latest)
  return {
    update: {
      agent,
      installedVersion: version,
      latestVersion: latest,
      command,
      runnable: plan.runnable,
      ...(models.length > 0 ? { models } : {})
    },
    installed: {
      agent,
      installedVersion: version,
      latestVersion: latest,
      updateAvailable: true,
      installSource,
      program: cli.program,
      command,
      runnable: plan.runnable
    }
  }
}

/** Full snapshot: all installed enabled CLIs plus the subset behind their latest release. */
export async function checkAgentCliUpdateSnapshot(
  settings: AgentCliUpdateSettings,
  requested: readonly string[] = LEGACY_AGENT_CLI_UPDATE_AGENTS
): Promise<AgentCliUpdateCheckResult> {
  const agents = [...new Set(requested)].filter(
    (agent): agent is AgentCliUpdateAgent =>
      isAgentCliUpdateAgent(agent) && isTuiAgentEnabled(agent, settings.disabledTuiAgents)
  )
  const call = { agents, updated: new Set<AgentCliUpdateAgent>() }
  answering.add(call)
  try {
    const entries = await Promise.all(agents.map((agent) => sharedCheck(agent, settings)))
    // An agent updated while this was out is read again, after its update.
    while (call.updated.size > 0) {
      const again = [...call.updated]
      call.updated.clear()
      const fresh = await Promise.all(again.map((agent) => sharedCheck(agent, settings)))
      again.forEach((agent, index) => {
        entries[agents.indexOf(agent)] = fresh[index]
      })
    }
    return {
      updates: entries.map((entry) => entry.update).filter((update) => update !== null),
      installed: entries.map((entry) => entry.installed).filter((item) => item !== null)
    }
  } finally {
    answering.delete(call)
  }
}

/** Enabled agents among `requested` whose own CLI is behind its latest release. */
export async function checkAgentCliUpdates(
  settings: AgentCliUpdateSettings,
  requested: readonly string[] = LEGACY_AGENT_CLI_UPDATE_AGENTS
): Promise<AgentCliUpdate[]> {
  return (await checkAgentCliUpdateSnapshot(settings, requested)).updates
}

/** Clients asking at once share one read of each agent. */
function sharedCheck(
  agent: AgentCliUpdateAgent,
  settings: AgentCliUpdateSettings
): Promise<CheckedAgentCli> {
  let check = checks.get(agent)
  if (!check) {
    check = checkThroughGate(agent, () => readAgentCliEntry(agent, settings))
      .catch((error: unknown) => {
        console.warn(`[agent-cli-update] ${agent} not checked:`, error)
        return { update: null, installed: null }
      })
      .finally(() => {
        if (checks.get(agent) === check) {
          checks.delete(agent)
        }
      })
    checks.set(agent, check)
  }
  return check
}

function runUpdate(
  agent: AgentCliUpdateAgent,
  settings: AgentCliUpdateSettings
): Promise<AgentCliUpdateRunResult> {
  // Later checks start their own read behind the update, and calls already out read this agent again.
  checks.delete(agent)
  for (const call of answering) {
    if (call.agents.includes(agent)) {
      call.updated.add(agent)
    }
  }
  return updateThroughGate(agent, () => updateAgentCli(agent, settings))
}

async function updateAgentCli(
  agent: AgentCliUpdateAgent,
  settings: AgentCliUpdateSettings
): Promise<AgentCliUpdateRunResult> {
  const cli = await findOwnAgentCli(agent, settings)
  if (!cli) {
    return { ok: false, output: `No ${agent} command of your own was found on this computer.` }
  }
  const version = await installedVersion(agent, cli)
  // An unread version compares equal to every gate, so the agent's own update still runs.
  const plan = updatePlan(agent, cli, version ?? '')
  if (!plan.runnable) {
    return { ok: false, output: `Run this to update:\n${plan.command}` }
  }
  const command = planCommand(cli, plan)
  let result: UpdaterRun
  try {
    result = await runAgentCliUpdater({
      program: cli.program,
      args: plan.args,
      cwd: homedir(),
      env: cli.env
    })
  } catch (error) {
    return { ok: false, output: error instanceof Error ? error.message : String(error), command }
  }
  // New chats and the model list read the replaced binary.
  agentModelCatalogStore.expireLaunchScopes((catalogAgent) => catalogAgent === agent)
  // The update may move the binary or leave its launcher untouched, so the CLI a new chat finds is read anew.
  const updated = (await findOwnAgentCli(agent, settings).catch(() => null)) ?? cli
  versions.delete(cli.program)
  versions.delete(updated.program)
  const after = await installedVersion(agent, updated)
  const output = [result.stdout, result.stderr, result.stoppedBecause ?? '']
    .map((text) => text.trim())
    .filter(Boolean)
    .join('\n')
  const latest = after ? await latestRelease(agent, after) : null
  // The version decides when readable: a failed run that leaves the CLI at the latest release is done
  // (e.g. a wrapper around a desktop app's CLI), and a clean exit still behind it (e.g. Homebrew) is not.
  const current =
    after && latest
      ? compareAppVersions(after, latest) >= 0
      : result.code === 0 && result.stoppedBecause === null
  return current ? { ok: true } : { ok: false, output, command }
}

/** Joins an update of `agent` already running on this host. */
export function runAgentCliUpdate(
  agent: AgentCliUpdateAgent,
  settings: AgentCliUpdateSettings
): Promise<AgentCliUpdateRunResult> {
  let run = runs.get(agent)
  if (!run) {
    run = runUpdate(agent, settings).finally(() => {
      runs.delete(agent)
      // Every client re-checks, so none keeps an answer from before the update.
      for (const listener of finishedListeners) {
        try {
          listener(agent)
        } catch (error) {
          console.warn(`[agent-cli-update] ${agent} finish not announced:`, error)
        }
      }
    })
    runs.set(agent, run)
  }
  return run
}

/** Calls `listener` with each agent whose update on this host finished, succeeded or not. */
export function onAgentCliUpdateFinished(
  listener: (agent: AgentCliUpdateAgent) => void
): () => void {
  finishedListeners.add(listener)
  return () => finishedListeners.delete(listener)
}

let stopAnnouncing = (): void => {}

/** Announces each finished update as a client event, so every client checks again; the latest runtime's emitter replaces the last. */
export function announceAgentCliUpdatesFinished(
  emit: (event: { type: 'agentCliUpdateFinished'; agent: AgentCliUpdateAgent }) => void
): void {
  stopAnnouncing()
  stopAnnouncing = onAgentCliUpdateFinished((agent) =>
    emit({ type: 'agentCliUpdateFinished', agent })
  )
}
