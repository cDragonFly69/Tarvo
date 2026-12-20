import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'

/** Fail-closed: the daemon host never falls back to Node daemon-entry.js when this is unavailable. */
export class RustTerminalDaemonUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'RustTerminalDaemonUnavailableError'
  }
}

export async function resolveRustTerminalDaemonExecutable(): Promise<string> {
  let executable: string
  try {
    executable = resolveRustRuntimePath()
  } catch (error) {
    throw new RustTerminalDaemonUnavailableError(
      `Rust terminal daemon binary could not be resolved: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    )
  }
  try {
    const stats = await stat(executable)
    if (!stats.isFile()) {
      throw new Error('path is not a regular file')
    }
    if (process.platform !== 'win32') {
      await access(executable, constants.X_OK)
    }
  } catch (error) {
    throw new RustTerminalDaemonUnavailableError(
      `Rust terminal daemon binary is missing or not executable at ${executable}: ${error instanceof Error ? error.message : String(error)}. Build it with \`node config/scripts/native-build/build-rust-runtime.mjs\` or set TAVRO_RUST_RUNTIME_PATH; Node daemon-entry.js fallback is disabled.`,
      { cause: error }
    )
  }
  return executable
}

export function buildRustTerminalDaemonArgs(
  scriptArgs: readonly string[],
  extraArgs: readonly string[] = []
): string[] {
  return ['terminal-daemon', ...scriptArgs, ...extraArgs, '--ready-stdout']
}
