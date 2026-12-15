import { join } from 'node:path'
import { runProcess, runProcessSync } from '@tavro/process-host'
import { RustNdjsonWorker } from '../../../rust-runtime/rust-ndjson-worker'
import {
  resolveRustRuntimePath,
  rustRuntimeBinaryName
} from '../../../rust-runtime/rust-runtime-path'
import type {
  MobileE2EETransport,
  MobileE2EEV2Ready
} from '../../../../shared/remote-runtime/e2ee/mobile-e2ee-v2-contract'

const MOBILE_REMOTE_BRIDGE_TIMEOUT_MS = 10_000
const MOBILE_REMOTE_BRIDGE_MAX_OUTPUT_BYTES = 16 * 1024 * 1024

export class RustMobileRemoteBridgeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RustMobileRemoteBridgeError'
  }
}

export function resolveMobileRemoteRustExecutable(): string {
  try {
    return resolveRustRuntimePath()
  } catch {
    return join(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
  }
}

export function invokeMobileRemoteSync<T>(
  payload: Record<string, unknown>,
  executable = resolveMobileRemoteRustExecutable()
): T {
  let result
  try {
    result = runProcessSync({
      program: executable,
      args: ['remote-mobile-bridge'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: MOBILE_REMOTE_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: MOBILE_REMOTE_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustMobileRemoteBridgeError(
      `tavro-rust remote-mobile-bridge failed to launch (${executable}): ${detail}`
    )
  }

  if (result.timedOut) {
    throw new RustMobileRemoteBridgeError('tavro-rust remote-mobile-bridge timed out')
  }
  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new RustMobileRemoteBridgeError(
      stderr || `tavro-rust remote-mobile-bridge exited with status ${String(result.code)}`
    )
  }
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust tavro-remote protocol JSON matches T.
    return JSON.parse(stdout) as T
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustMobileRemoteBridgeError(
      `Invalid JSON from tavro-rust remote-mobile-bridge: ${detail}`
    )
  }
}

export async function invokeMobileRemoteAsync<T>(
  payload: Record<string, unknown>,
  executable = resolveMobileRemoteRustExecutable()
): Promise<T> {
  let result
  try {
    result = await runProcess({
      program: executable,
      args: ['remote-mobile-bridge'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: MOBILE_REMOTE_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: MOBILE_REMOTE_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustMobileRemoteBridgeError(
      `tavro-rust remote-mobile-bridge failed to launch (${executable}): ${detail}`
    )
  }

  if (result.timedOut) {
    throw new RustMobileRemoteBridgeError('tavro-rust remote-mobile-bridge timed out')
  }
  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new RustMobileRemoteBridgeError(
      stderr || `tavro-rust remote-mobile-bridge exited with status ${String(result.code)}`
    )
  }
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust tavro-remote protocol JSON matches T.
    return JSON.parse(stdout) as T
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RustMobileRemoteBridgeError(
      `Invalid JSON from tavro-rust remote-mobile-bridge: ${detail}`
    )
  }
}

export class MobileRemoteNdjsonClient {
  private readonly worker: RustNdjsonWorker<
    Record<string, unknown>,
    { ok?: boolean; error?: string }
  >

  constructor(executable = resolveMobileRemoteRustExecutable()) {
    this.worker = new RustNdjsonWorker({
      subcommand: 'remote-mobile-bridge',
      executable
    })
  }

  async request<T>(payload: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    try {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust remote-mobile-bridge response matches T.
      return (await this.worker.request(payload, signal)) as unknown as T
    } catch (error) {
      if (error instanceof RustMobileRemoteBridgeError) {
        throw error
      }
      const detail = error instanceof Error ? error.message : String(error)
      throw new RustMobileRemoteBridgeError(detail)
    }
  }

  dispose(): void {
    this.worker.dispose()
  }
}

export type RustE2EEV2SessionCreated =
  | { ok: false }
  | {
      ok: true
      ready: MobileE2EEV2Ready
      transcriptHashB64: string
      mobileToDesktopKeyB64: string
      desktopToMobileKeyB64: string
      derivedSessionIdB64: string
    }

export function createMobileE2EEV2SessionViaRust(args: {
  sessionId: string
  hello: unknown
  serverSecretKey: Uint8Array
  expectedTransport: MobileE2EETransport
  expectedRelayHostId?: string
  desktopNonce: Uint8Array
  executable?: string
}): RustE2EEV2SessionCreated {
  return invokeMobileRemoteSync<RustE2EEV2SessionCreated>(
    {
      op: 'e2ee_v2_session_create',
      sessionId: args.sessionId,
      hello: args.hello,
      serverSecretKeyB64: Buffer.from(args.serverSecretKey).toString('base64'),
      expectedTransport: args.expectedTransport,
      expectedRelayHostId: args.expectedRelayHostId ?? null,
      desktopNonceB64: Buffer.from(args.desktopNonce).toString('base64')
    },
    args.executable
  )
}

export function openMobileE2EEV2FrameViaRust(args: {
  frame: Uint8Array
  key: Uint8Array
  sessionId: Uint8Array
  direction: 'mobile-to-desktop' | 'desktop-to-mobile'
  payloadKind: 'text' | 'binary'
  expectedCounter: bigint
  executable?: string
}): Uint8Array | null {
  const res = invokeMobileRemoteSync<{ plaintextB64: string | null }>(
    {
      op: 'e2ee_v2_open_frame',
      frameB64: Buffer.from(args.frame).toString('base64'),
      keyB64: Buffer.from(args.key).toString('base64'),
      sessionIdB64: Buffer.from(args.sessionId).toString('base64'),
      direction: args.direction,
      payloadKind: args.payloadKind,
      expectedCounter: Number(args.expectedCounter)
    },
    args.executable
  )
  return res.plaintextB64 === null ? null : Buffer.from(res.plaintextB64, 'base64')
}

export function sealMobileE2EEV2FrameViaRust(args: {
  payload: Uint8Array
  key: Uint8Array
  sessionId: Uint8Array
  direction: 'mobile-to-desktop' | 'desktop-to-mobile'
  payloadKind: 'text' | 'binary'
  counter: bigint
  executable?: string
}): Uint8Array {
  const res = invokeMobileRemoteSync<{ frameB64: string }>(
    {
      op: 'e2ee_v2_seal_frame',
      payloadB64: Buffer.from(args.payload).toString('base64'),
      keyB64: Buffer.from(args.key).toString('base64'),
      sessionIdB64: Buffer.from(args.sessionId).toString('base64'),
      direction: args.direction,
      payloadKind: args.payloadKind,
      counter: Number(args.counter)
    },
    args.executable
  )
  return Buffer.from(res.frameB64, 'base64')
}
