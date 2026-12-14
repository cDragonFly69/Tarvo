import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import { getControlSocketPath, type SystemSshResolvedConfig } from './ssh-control-socket'
import {
  buildForwardProcessSshArgsViaRust,
  buildSshTargetDestinationArgsViaRust,
  buildSystemSshArgsViaRust,
  isOpenSshConfigBackedTargetViaRust,
  shouldDisableControlMasterViaRust
} from '../config/rust-remote-ssh-terminal-bridge'

export type SystemSshBuildArgsOptions = {
  configFile?: string
  resolvedConfig?: SystemSshResolvedConfig | null
  disableControlMaster?: boolean
  suppressTavroControlMaster?: boolean
  gssapiOnly?: boolean
  nonInteractive?: boolean
  /** Keeps OpenSSH's channel-open failures on stderr even under a quieter configured LogLevel. */
  logChannelFailures?: boolean
  /** Only proven absence of a matching Host/Match block permits stored endpoint overrides; unknown keeps the alias authoritative. */
  aliasClaimedByConfig?: boolean
  /** Dial Tavro's held `ssh -L` forward instead of the target's proxy. See `system-ssh-loopback-route`. */
  loopbackRoute?: SystemSshLoopbackRouteArgs
  /** Server-alive probes for a long-lived unmultiplexed process, which no ControlMaster watches. */
  keepAlive?: boolean
}

export type SystemSshLoopbackRouteArgs = {
  localPort: number
  hostKeyAlias: string
}

export function buildSshArgs(target: SshTarget, options?: SystemSshBuildArgsOptions): string[] {
  const controlPath = getTavroControlSocketPath(target, options)
  return buildSystemSshArgsViaRust(target, options, controlPath)
}

/** Saved-target routing and login args, separate from Tavro transport options. */
export function appendSshTargetDestinationArgs(
  args: string[],
  target: SshTarget,
  options?: Pick<SystemSshBuildArgsOptions, 'aliasClaimedByConfig' | 'gssapiOnly' | 'loopbackRoute'>
): void {
  args.push(...buildSshTargetDestinationArgsViaRust(target, options))
}

/** Forwards must own their listener and refusal stderr: a mux client exits while its master retains both. If standalone auth cannot repeat, managed tunnels use the master's exec bridge. */
export function buildForwardProcessSshArgs(
  target: SshTarget,
  options?: SystemSshBuildArgsOptions
): string[] {
  return buildForwardProcessSshArgsViaRust(target, options)
}

export function getTavroControlSocketPath(
  target: SshTarget,
  options?: SystemSshBuildArgsOptions
): string | null {
  if (shouldDisableControlMasterViaRust(target, options)) {
    return null
  }
  return getControlSocketPath(target, options?.resolvedConfig, options?.gssapiOnly === true)
}

export function getSystemSshBuildArgsFromOperationOptions(
  options: SystemSshBuildArgsOptions | undefined
): SystemSshBuildArgsOptions | undefined {
  const buildArgsOptions: SystemSshBuildArgsOptions = {}
  if (options?.configFile !== undefined) {
    buildArgsOptions.configFile = options.configFile
  }
  if (options?.resolvedConfig !== undefined) {
    buildArgsOptions.resolvedConfig = options.resolvedConfig
  }
  if (options?.disableControlMaster === true) {
    buildArgsOptions.disableControlMaster = true
  }
  if (options?.suppressTavroControlMaster === true) {
    buildArgsOptions.suppressTavroControlMaster = true
  }
  if (options?.gssapiOnly === true) {
    buildArgsOptions.gssapiOnly = true
  }
  if (options?.nonInteractive === true) {
    buildArgsOptions.nonInteractive = true
  }
  if (options?.aliasClaimedByConfig === false) {
    buildArgsOptions.aliasClaimedByConfig = false
  }
  if (options?.loopbackRoute !== undefined) {
    buildArgsOptions.loopbackRoute = options.loopbackRoute
  }
  return Object.keys(buildArgsOptions).length === 0 ? undefined : buildArgsOptions
}

export function isOpenSshConfigBackedTarget(
  target: Pick<SshTarget, 'source' | 'configHost' | 'host'>
): boolean {
  return isOpenSshConfigBackedTargetViaRust(target)
}
