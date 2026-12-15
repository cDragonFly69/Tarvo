import { StringDecoder } from 'node:string_decoder'
import type { SshConnectionManager } from '../connection/ssh-connection-manager'
import type { SshExecOptions } from '../connection/ssh-exec-options'
import { powerShellCommand } from '../remote-exec/ssh-remote-powershell'
import type { FilesystemPathFlavor } from '../../../shared/file-access/filesystem-path-flavor'
import { buildPosixStdoutFence } from '../../../shared/shell/launch/posix-stdout-fence'
import {
  buildPosixBrowseCommandSyncViaRust,
  buildWindowsBrowseScriptSyncViaRust,
  isPosixCommandNotFoundViaRust,
  parseRemoteBrowseOutputViaRust
} from '../config/rust-remote-ssh-files-bridge'

type RemoteDirEntry = {
  name: string
  isDirectory: boolean
}

export type RemoteBrowseResult = {
  entries: RemoteDirEntry[]
  resolvedPath: string
  pathFlavor: FilesystemPathFlavor
}

const SSH_BROWSE_TIMEOUT_MS = 15_000

// Preserve exit status so fallback distinguishes missing PowerShell from its own actual failure.
class RemoteBrowseError extends Error {
  constructor(
    message: string,
    readonly exitCode: number | null
  ) {
    super(message)
    this.name = 'RemoteBrowseError'
  }
}

// Browse via raw exec before repo-add because relay fs.readDir needs workspace-root ACLs.
export async function browseSshDirectory(
  manager: SshConnectionManager | null,
  targetId: string,
  dirPath: string
): Promise<RemoteBrowseResult> {
  if (!manager) {
    throw new Error('SSH connection manager not initialized')
  }
  const conn = manager.getConnection(targetId)
  if (!conn) {
    throw new Error(`SSH connection "${targetId}" not found`)
  }

  try {
    return await browseWithPosixShell(conn, dirPath)
  } catch (posixError) {
    // Only a host-answered nonzero exit permits Windows fallback; never reinterpret lost contact as host dialect.
    if (!(posixError instanceof RemoteBrowseError)) {
      throw posixError
    }
    try {
      return await browseWithWindowsPowerShell(conn, dirPath)
    } catch (fallbackError) {
      // Missing PowerShell preserves POSIX failure; otherwise surface the actual PowerShell error.
      throw (await isPosixCommandNotFound(fallbackError)) ? posixError : fallbackError
    }
  }
}

type SshBrowseConnection = NonNullable<ReturnType<SshConnectionManager['getConnection']>>

function browseWithPosixShell(
  conn: SshBrowseConnection,
  dirPath: string
): Promise<RemoteBrowseResult> {
  // Bypass ls aliases and propagate listing failure; test -d follows valid directory symlinks unlike ls -p.
  const command = buildPosixBrowseCommandSyncViaRust(dirPath)
  return runBrowseCommand(conn, command, 'posix')
}

function browseWithWindowsPowerShell(
  conn: SshBrowseConnection,
  dirPath: string
): Promise<RemoteBrowseResult> {
  const script = buildWindowsBrowseScriptSyncViaRust(dirPath)
  return runBrowseCommand(conn, powerShellCommand(script), 'win32', { wrapCommand: false })
}

async function runBrowseCommand(
  conn: SshBrowseConnection,
  command: string,
  pathFlavor: FilesystemPathFlavor,
  options?: SshExecOptions
): Promise<RemoteBrowseResult> {
  // Fence startup stdout so login banners cannot become resolved paths.
  const fence = options?.wrapCommand === false ? null : buildPosixStdoutFence(command, 'SSH')
  const remoteCommand = fence?.command ?? command
  const channel = await conn.execWithClosedStdin(remoteCommand, options)

  return new Promise((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    // SSH packets can end mid-character; decoders carry partial bytes into the next packet.
    const stdoutDecoder = new StringDecoder('utf8')
    const stderrDecoder = new StringDecoder('utf8')
    let exitCode: number | null = null
    let exitObserved = false
    let settled = false
    let timeout: ReturnType<typeof setTimeout> | null = null

    const cleanup = (): void => {
      if (timeout) {
        clearTimeout(timeout)
        timeout = null
      }
      channel.off('data', onStdoutData)
      channel.stderr.off('data', onStderrData)
      channel.off('exit', onExit)
      channel.off('close', onClose)
      channel.off('error', onError)
      channel.stderr.off('error', onError)
    }
    const rejectOnce = (error: Error): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      reject(error)
    }
    const closeChannel = (): void => {
      const closable = channel as { close?: () => void; destroy?: () => void }
      try {
        if (typeof closable.close === 'function') {
          closable.close()
        } else if (typeof closable.destroy === 'function') {
          closable.destroy()
        }
      } catch {}
    }
    const onTimeout = (): void => {
      // No relay deadline exists before project-add; bound raw exec so browsing cannot hang forever.
      rejectOnce(new Error('Remote directory listing timed out'))
      closeChannel()
    }
    const resolveOnce = (result: RemoteBrowseResult): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      resolve(result)
    }

    const onStdoutData = (data: Buffer): void => {
      stdout += stdoutDecoder.write(data)
    }
    const onStderrData = (data: Buffer): void => {
      stderr += stderrDecoder.write(data)
    }
    // Capture exit before close to distinguish failed ls plus successful pwd from empty directory.
    const onExit = (code: number | null): void => {
      exitObserved = true
      exitCode = code
    }
    const onError = (error: Error): void => {
      rejectOnce(error)
    }
    const onClose = (code?: number | null): void => {
      // ssh2 may emit exit before exec resolves; close repeats status.
      if (!exitObserved && typeof code === 'number') {
        exitCode = code
      }
      stdout += stdoutDecoder.end()
      stderr += stderrDecoder.end()
      stdout = fence?.readStdout(stdout) ?? stdout
      void parseRemoteBrowseOutputViaRust(stdout, stderr, exitCode, pathFlavor).then(
        (parsed) => {
          if (!parsed.ok) {
            const message = parsed.error || 'Remote listing failed'
            rejectOnce(
              parsed.errorKind === 'remote_browse_error'
                ? new RemoteBrowseError(message, parsed.exitCode ?? exitCode)
                : new Error(message)
            )
            return
          }
          resolveOnce({
            entries: parsed.entries ?? [],
            resolvedPath: parsed.resolvedPath ?? '',
            pathFlavor: parsed.pathFlavor ?? pathFlavor
          })
        },
        (error: unknown) => {
          rejectOnce(error instanceof Error ? error : new Error(String(error)))
        }
      )
    }

    channel.on('data', onStdoutData)
    channel.stderr.on('data', onStderrData)
    channel.on('exit', onExit)
    channel.on('close', onClose)
    // Own channel/stderr errors so disappearing hosts cannot crash main.
    channel.on('error', onError)
    channel.stderr.on('error', onError)
    timeout = setTimeout(onTimeout, SSH_BROWSE_TIMEOUT_MS)
    if (typeof timeout.unref === 'function') {
      timeout.unref()
    }
  })
}

// PowerShell-not-found means the Windows fallback never ran.
async function isPosixCommandNotFound(error: unknown): Promise<boolean> {
  if (!(error instanceof RemoteBrowseError)) {
    return false
  }
  return isPosixCommandNotFoundViaRust(error.exitCode)
}
