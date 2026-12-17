import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import {
  proxyCliInstallCommand,
  resolveCliInstallProxyEnvironment,
  type ProxyCliInstallAgent,
  type ProxyCliInstallErrorCode,
  type ProxyCliInstallOperation,
  type ProxyCliInstallPhase
} from '../../shared/network/proxy-cli-install'
import type { AgentCliUpdateSettings } from '../agent-cli-update/agent-cli-own-install'
import { installAntigravityCli } from './proxy-cli-install-antigravity'
import {
  type EntryDetection,
  type ProxyCliInstallDetectionDeps,
  resolveProxyCliInstallBaseEnv
} from './proxy-cli-install-detection'
import {
  createProxyCliInstallNetwork,
  type ProxyCliInstallNetworkOptions
} from './proxy-cli-install-network'
import {
  downloadInstallerScript,
  ProxyCliInstallRunError,
  runInstallerScript,
  runNpmInstaller,
  type InstallerProcessRunner
} from './proxy-cli-install-process'
import { resolveProxyCliInstallRecipe } from './proxy-cli-install-recipes'

export type ProxyCliInstallExecutorDeps = ProxyCliInstallDetectionDeps & {
  networkOptions?: Omit<ProxyCliInstallNetworkOptions, 'env'>
  runProcess?: InstallerProcessRunner
  installAntigravity?: typeof installAntigravityCli
  processTimeoutMs?: number
}

export type ProxyCliInstallExecutionResult = {
  detection: EntryDetection
  installerVersion: string | null
}

export async function executeProxyCliInstall(input: {
  agent: ProxyCliInstallAgent
  operation: ProxyCliInstallOperation
  signal: AbortSignal
  settings: AgentCliUpdateSettings & GlobalSettings
  platform: NodeJS.Platform
  arch: string
  deps: ProxyCliInstallExecutorDeps
  previousProgram: string | null
  invalidateVersion: (program: string) => void
  verify: (
    agent: ProxyCliInstallAgent,
    settings: AgentCliUpdateSettings & GlobalSettings,
    recheck: boolean
  ) => Promise<EntryDetection>
  onPhase: (phase: ProxyCliInstallPhase) => void
  onProgress: (downloadedBytes: number, totalBytes: number | null) => void
}): Promise<ProxyCliInstallExecutionResult> {
  const { agent, operation, signal, settings, platform, arch, deps } = input
  const recipeResolution = resolveProxyCliInstallRecipe(agent, platform, arch)
  if (!recipeResolution.ok) {
    throw new ProxyCliInstallRunError(
      'unsupportedPlatform',
      'This CLI installer is not available on this platform.'
    )
  }
  const baseEnv = await resolveProxyCliInstallBaseEnv(agent, settings, deps)
  const proxyEnv = resolveCliInstallProxyEnvironment(settings, baseEnv)
  if (!proxyEnv.ok) {
    throw new ProxyCliInstallRunError('invalidProxy', proxyEnv.message)
  }
  operation.viaProxy = proxyEnv.viaProxy
  operation.proxyLabel = proxyEnv.proxyLabel
  const network = createProxyCliInstallNetwork(settings, {
    ...deps.networkOptions,
    env: baseEnv
  })
  if (!network.ok) {
    throw new ProxyCliInstallRunError('invalidProxy', network.message)
  }
  const { fetch } = network.network
  let tempDirectory: string | null = null
  try {
    const recipe = recipeResolution.recipe
    let installerVersion: string | null = null
    if (recipe.kind === 'script') {
      input.onPhase('downloading')
      const script = await downloadInstallerScript(fetch, recipe.url, { signal })
      input.onPhase('installing')
      tempDirectory = await mkdtemp(join(tmpdir(), 'tavro-cli-install-'))
      const scriptPath = join(
        tempDirectory,
        recipe.shell === 'windows' ? 'install.ps1' : 'install.sh'
      )
      await writeFile(scriptPath, script, { encoding: 'utf8', mode: 0o600 })
      await runInstallerScript(
        {
          scriptPath,
          shell: recipe.shell,
          env: proxyEnv.env,
          signal,
          ...(deps.processTimeoutMs ? { timeoutMs: deps.processTimeoutMs } : {})
        },
        deps.runProcess
      )
    } else if (recipe.kind === 'npm') {
      input.onPhase('installing')
      await runNpmInstaller(
        {
          packageName: recipe.packageName,
          env: proxyEnv.env,
          platform,
          signal,
          ...(deps.processTimeoutMs ? { timeoutMs: deps.processTimeoutMs } : {})
        },
        deps.runProcess
      )
    } else {
      input.onPhase('downloading')
      const install = deps.installAntigravity ?? installAntigravityCli
      const result = await install({
        fetch,
        env: proxyEnv.env,
        platform,
        arch,
        signal,
        onPhase: (phase) => input.onPhase(phase),
        onBytes: (downloadedBytes, totalBytes) => input.onProgress(downloadedBytes, totalBytes)
      })
      installerVersion = result.version
    }
    if (signal.aborted) {
      throw signal.reason ?? new DOMException('Aborted', 'AbortError')
    }
    input.onPhase('verifying')
    if (input.previousProgram) {
      input.invalidateVersion(input.previousProgram)
    }
    let detection: EntryDetection
    try {
      detection = await input.verify(agent, settings, true)
    } catch (error) {
      throw new ProxyCliInstallRunError(
        'verificationFailed',
        error instanceof Error ? error.message : String(error)
      )
    }
    if (!detection.installed) {
      throw new ProxyCliInstallRunError(
        'verificationFailed',
        `The installer finished, but ${proxyCliInstallCommand(agent)} was not found on this host.`
      )
    }
    return { detection, installerVersion }
  } finally {
    if (tempDirectory) {
      await rm(tempDirectory, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

export function classifyProxyCliInstallError(
  error: unknown,
  phase: ProxyCliInstallPhase
): { code: ProxyCliInstallErrorCode; message: string } {
  if (error instanceof ProxyCliInstallRunError) {
    return { code: error.errorCode, message: error.message }
  }
  if (error instanceof Error && error.name === 'TimeoutError') {
    return { code: 'timedOut', message: error.message }
  }
  const message = error instanceof Error ? error.message : String(error)
  const code: ProxyCliInstallErrorCode =
    phase === 'downloading'
      ? 'downloadFailed'
      : phase === 'installing'
        ? 'installFailed'
        : phase === 'verifying'
          ? 'verificationFailed'
          : 'unknown'
  return { code, message }
}
