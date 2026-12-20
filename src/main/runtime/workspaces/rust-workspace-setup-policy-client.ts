import type { spawnProcess } from '@tavro/process-host'
import { RustNdjsonWorker } from '../../rust-runtime/rust-ndjson-worker'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'

export type WorkspaceSetupPolicyInput = {
  isBotWorker: boolean
  requestedSetup?: 'run' | 'skip' | 'inherit'
  repoSetupRunPolicy?: 'run-by-default' | 'skip-by-default' | 'ask'
  botWorkerAutoSetupEnabled?: boolean
  hasSetupScript?: boolean
}

export type WorkspaceSetupPolicyDecision = {
  setupDecision: 'run' | 'skip'
  runSetup: boolean
  createSetupTerminal: boolean
  activateSetupTerminal: boolean
  preferAgentChatFocus: boolean
  reason: string
}

export type PosixSetupShellInput = {
  preferredShell?: string
  candidatePaths?: readonly string[]
  verifyOnDisk?: boolean
}

export type PosixSetupShellResolution = {
  executable: string
  shellName: 'bash' | 'sh'
  loginFlag: '-lc' | '-c'
  fallbackUsed: boolean
}

export type PosixSetupCommandInput = {
  runnerScriptPath: string
  completionMarkerPrefix?: string
  preferredShell?: string
  candidatePaths?: readonly string[]
  verifyOnDisk?: boolean
}

export type PosixSetupCommandResult = {
  shell: PosixSetupShellResolution
  runnerCommand: string
  command: string
}

export class WorkspaceSetupPolicyRustUnavailableError extends Error {
  readonly code = 'WORKSPACE_SETUP_POLICY_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust runtime-workspace-setup-policy is unavailable: ${detail}`)
    this.name = 'WorkspaceSetupPolicyRustUnavailableError'
  }
}

type WorkspaceSetupPolicyRequest =
  | ({ op: 'evaluate_policy' } & WorkspaceSetupPolicyInput)
  | ({ op: 'resolve_posix_shell' } & PosixSetupShellInput)
  | ({ op: 'build_posix_setup_command' } & PosixSetupCommandInput)

type WorkspaceSetupPolicyResponse = {
  ok?: boolean
  error?: string
  decision?: WorkspaceSetupPolicyDecision
  shell?: PosixSetupShellResolution
  setupCommand?: PosixSetupCommandResult
}

let sharedWorker: RustNdjsonWorker<
  WorkspaceSetupPolicyRequest,
  WorkspaceSetupPolicyResponse
> | null = null
let sharedWorkerExecutable: string | null = null

function getSharedWorker(): RustNdjsonWorker<
  WorkspaceSetupPolicyRequest,
  WorkspaceSetupPolicyResponse
> {
  const executable = resolveRustRuntimePath()
  if (!sharedWorker || sharedWorkerExecutable !== executable) {
    sharedWorker?.dispose()
    sharedWorker = new RustNdjsonWorker<WorkspaceSetupPolicyRequest, WorkspaceSetupPolicyResponse>({
      subcommand: 'runtime-workspace-setup-policy',
      executable
    })
    sharedWorkerExecutable = executable
  }
  return sharedWorker
}

export function createRustWorkspaceSetupPolicyClient(options?: {
  executable?: string
  spawn?: typeof spawnProcess
}) {
  const executable = options?.executable
  const worker =
    executable || options?.spawn
      ? new RustNdjsonWorker<WorkspaceSetupPolicyRequest, WorkspaceSetupPolicyResponse>({
          subcommand: 'runtime-workspace-setup-policy',
          executable: executable ?? resolveRustRuntimePath(),
          ...(options?.spawn ? { spawn: options.spawn } : {})
        })
      : getSharedWorker()

  async function request(input: WorkspaceSetupPolicyRequest, signal?: AbortSignal) {
    try {
      return await worker.request(input, signal)
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        (error.code === 'ENOENT' || error.code === 'EACCES')
      ) {
        throw new WorkspaceSetupPolicyRustUnavailableError(error.message)
      }
      throw error
    }
  }

  return {
    async evaluatePolicy(
      input: WorkspaceSetupPolicyInput,
      signal?: AbortSignal
    ): Promise<WorkspaceSetupPolicyDecision> {
      const res = await request({ op: 'evaluate_policy', ...input }, signal)
      if (!res.decision) {
        throw new Error('tavro-rust runtime-workspace-setup-policy returned empty decision')
      }
      return res.decision
    },

    async resolvePosixShell(
      input: PosixSetupShellInput = {},
      signal?: AbortSignal
    ): Promise<PosixSetupShellResolution> {
      const res = await request({ op: 'resolve_posix_shell', ...input }, signal)
      if (!res.shell) {
        throw new Error('tavro-rust runtime-workspace-setup-policy returned empty shell resolution')
      }
      return res.shell
    },

    async buildPosixSetupCommand(
      input: PosixSetupCommandInput,
      signal?: AbortSignal
    ): Promise<PosixSetupCommandResult> {
      const res = await request({ op: 'build_posix_setup_command', ...input }, signal)
      if (!res.setupCommand) {
        throw new Error('tavro-rust runtime-workspace-setup-policy returned empty setup command')
      }
      return res.setupCommand
    },

    dispose(): void {
      if (executable || options?.spawn) {
        worker.dispose()
      }
    }
  }
}

export function evaluateWorkspaceSetupPolicyViaRust(
  input: WorkspaceSetupPolicyInput,
  signal?: AbortSignal
): Promise<WorkspaceSetupPolicyDecision> {
  return createRustWorkspaceSetupPolicyClient().evaluatePolicy(input, signal)
}

export function resolvePosixSetupShellViaRust(
  input: PosixSetupShellInput = {},
  signal?: AbortSignal
): Promise<PosixSetupShellResolution> {
  return createRustWorkspaceSetupPolicyClient().resolvePosixShell(input, signal)
}

export function buildPosixSetupCommandViaRust(
  input: PosixSetupCommandInput,
  signal?: AbortSignal
): Promise<PosixSetupCommandResult> {
  return createRustWorkspaceSetupPolicyClient().buildPosixSetupCommand(input, signal)
}

export function disposeSharedWorkspaceSetupPolicyWorker(): void {
  sharedWorker?.dispose()
  sharedWorker = null
  sharedWorkerExecutable = null
}
