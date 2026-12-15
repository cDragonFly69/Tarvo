import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { SystemSshBuildArgsOptions } from '../system-transport/system-ssh-args'
import { invokeRemoteSubcommandSync } from './rust-remote-ssh-bridge'

function serializeTargetArgsInput(
  target: Partial<SshTarget> & Pick<SshTarget, 'host'>
): Record<string, unknown> {
  return {
    source: target.source,
    configHost: target.configHost,
    host: target.host,
    port: target.port,
    username: target.username,
    identityFile: target.identityFile,
    identityAgent: target.identityAgent,
    identitiesOnly: target.identitiesOnly,
    gssapiAuthentication: target.gssapiAuthentication,
    jumpHost: target.jumpHost,
    proxyCommand: target.proxyCommand,
    systemSshConnectionReuse: target.systemSshConnectionReuse
  }
}

function serializeBuildArgsOptions(
  options?: SystemSshBuildArgsOptions
): Record<string, unknown> | undefined {
  if (!options) {
    return undefined
  }
  return {
    configFile: options.configFile,
    resolvedConfig: options.resolvedConfig
      ? {
          controlMaster: options.resolvedConfig.controlMaster,
          controlPath: options.resolvedConfig.controlPath
        }
      : undefined,
    disableControlMaster: options.disableControlMaster,
    suppressTavroControlMaster: options.suppressTavroControlMaster,
    gssapiOnly: options.gssapiOnly,
    nonInteractive: options.nonInteractive,
    logChannelFailures: options.logChannelFailures,
    aliasClaimedByConfig: options.aliasClaimedByConfig,
    loopbackRoute: options.loopbackRoute,
    keepAlive: options.keepAlive
  }
}

export function buildSystemSshArgsViaRust(
  target: SshTarget,
  options?: SystemSshBuildArgsOptions,
  controlPath?: string | null,
  executable?: string
): string[] {
  const res = invokeRemoteSubcommandSync<{ args: string[] }>(
    'remote-ssh-bridge',
    {
      op: 'build_system_ssh_args',
      target: serializeTargetArgsInput(target),
      options: serializeBuildArgsOptions(options),
      controlPath: controlPath ?? null
    },
    executable
  )
  return res.args
}

export function buildSshTargetDestinationArgsViaRust(
  target: SshTarget,
  options?: Pick<
    SystemSshBuildArgsOptions,
    'aliasClaimedByConfig' | 'gssapiOnly' | 'loopbackRoute'
  >,
  executable?: string
): string[] {
  const res = invokeRemoteSubcommandSync<{ args: string[] }>(
    'remote-ssh-bridge',
    {
      op: 'build_ssh_destination_args',
      target: serializeTargetArgsInput(target),
      options: serializeBuildArgsOptions(options)
    },
    executable
  )
  return res.args
}

export function buildPlainSshTerminalArgsViaRust(
  target: SshTarget,
  aliasClaimedByConfig?: boolean,
  executable?: string
): string[] {
  const res = invokeRemoteSubcommandSync<{ args: string[] }>(
    'remote-ssh-bridge',
    {
      op: 'build_plain_ssh_terminal_args',
      target: serializeTargetArgsInput(target),
      aliasClaimedByConfig
    },
    executable
  )
  return res.args
}

export function buildForwardProcessSshArgsViaRust(
  target: SshTarget,
  options?: SystemSshBuildArgsOptions,
  executable?: string
): string[] {
  const res = invokeRemoteSubcommandSync<{ args: string[] }>(
    'remote-ssh-bridge',
    {
      op: 'build_forward_process_ssh_args',
      target: serializeTargetArgsInput(target),
      options: serializeBuildArgsOptions(options)
    },
    executable
  )
  return res.args
}

export function shouldDisableControlMasterViaRust(
  target: SshTarget,
  options?: SystemSshBuildArgsOptions,
  executable?: string
): boolean {
  const res = invokeRemoteSubcommandSync<{ disabled: boolean }>(
    'remote-ssh-bridge',
    {
      op: 'should_disable_control_master',
      target: serializeTargetArgsInput(target),
      options: serializeBuildArgsOptions(options)
    },
    executable
  )
  return res.disabled
}

export function isOpenSshConfigBackedTargetViaRust(
  target: Pick<SshTarget, 'source' | 'configHost' | 'host'>,
  executable?: string
): boolean {
  const res = invokeRemoteSubcommandSync<{ configBacked: boolean }>(
    'remote-ssh-bridge',
    {
      op: 'is_open_ssh_config_backed_target',
      target: serializeTargetArgsInput(target)
    },
    executable
  )
  return res.configBacked
}

export function encodeBinaryFrameViaRust(
  frameType: number,
  id: number,
  ack: number,
  payload: Buffer | Uint8Array,
  executable?: string
): Buffer {
  const payloadBase64 = Buffer.from(
    payload.buffer,
    payload.byteOffset,
    payload.byteLength
  ).toString('base64')
  const res = invokeRemoteSubcommandSync<{
    encoded: boolean
    frameBase64?: string
    error?: string
  }>(
    'remote-ssh-bridge',
    {
      op: 'encode_frame',
      frameType,
      id,
      ack,
      payloadBase64
    },
    executable
  )
  if (!res.encoded || typeof res.frameBase64 !== 'string') {
    throw new Error(res.error || 'Failed to encode binary frame')
  }
  return Buffer.from(res.frameBase64, 'base64')
}

export type RustDecodedBinaryFrame = {
  type: number
  id: number
  ack: number
  payload: Buffer
}

export function decodeBinaryFramesViaRust(
  buffer: Buffer | Uint8Array,
  executable?: string
): {
  frames: RustDecodedBinaryFrame[]
  errors: string[]
  remaining: Buffer
} {
  const bufferBase64 = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength).toString(
    'base64'
  )
  const res = invokeRemoteSubcommandSync<{
    frames: { type: number; id: number; ack: number; payloadBase64: string }[]
    errors: string[]
    remainingBase64: string
  }>('remote-ssh-bridge', { op: 'decode_frames', bufferBase64 }, executable)
  return {
    frames: res.frames.map((frame) => ({
      type: frame.type,
      id: frame.id,
      ack: frame.ack,
      payload: Buffer.from(frame.payloadBase64, 'base64')
    })),
    errors: res.errors,
    remaining: Buffer.from(res.remainingBase64, 'base64')
  }
}

export function validateJsonRpcViaRust<T>(payload: Buffer | Uint8Array, executable?: string): T {
  const payloadBase64 = Buffer.from(
    payload.buffer,
    payload.byteOffset,
    payload.byteLength
  ).toString('base64')
  const res = invokeRemoteSubcommandSync<{
    valid: boolean
    message?: T
    error?: string
  }>('remote-ssh-bridge', { op: 'validate_json_rpc', payloadBase64 }, executable)
  if (!res.valid || res.message === undefined) {
    throw new Error(res.error || 'Invalid JSON-RPC payload')
  }
  return res.message
}
