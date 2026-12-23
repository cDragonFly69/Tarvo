import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { withCliRuntimeOnPathAsync } from '../../shared/shell/command-resolution/node-cli-command-async-resolution'
import { getSpawnArgsForWindows } from '../../shared/shell/launch/windows-batch-spawn'
import { GROK_LOGIN_TIMEOUT_MS } from '../../shared/agent-accounts/grok/grok-managed-accounts'
import { readGrokAuthFileIdentity } from './auth-file'

export class GrokLoginCancelledError extends Error {
  constructor() {
    super('Grok sign-in was cancelled.')
    this.name = 'GrokLoginCancelledError'
  }
}

export class GrokCliMissingError extends Error {
  constructor() {
    super('Grok CLI is not installed.')
    this.name = 'GrokCliMissingError'
  }
}

export type GrokLoginSessionDeps = {
  /** Resolves the executable; a missing program returns null. */
  resolveCommand: (command: string) => Promise<string | null>
  /** Spawns the process; injectable for tests. */
  spawnProcess?: typeof spawn
  /** Observes auth.json while waiting; used to detect a successful login even if the CLI lingers. */
  pollIntervalMs?: number
  timeoutMs?: number
}

const MAX_OUTPUT_CHARS = 4_000
const AUTH_URL_PATTERN = /https:\/\/[^\s"'<>]+/g

/** Finds the first https URL the CLI prints, as its browser sign-in link. */
export function parseGrokLoginAuthUrl(text: string): string | null {
  const matches = text.match(AUTH_URL_PATTERN)
  if (!matches) {
    return null
  }
  for (const candidate of matches) {
    try {
      const url = new URL(candidate.replace(/[).,;]+$/, ''))
      if (url.protocol === 'https:' && /(^|\.)(x\.ai|grok\.com)$/i.test(url.hostname)) {
        return url.toString()
      }
    } catch {
      /* skip malformed captures */
    }
  }
  return null
}

export type GrokLoginSessionCallbacks = {
  onAuthUrl?: (url: string) => void
  /** Registered synchronously once the child exists; returns true when cancellation was accepted. */
  setCancel?: (cancel: () => boolean) => void
}

/**
 * Runs `grok login` with GROK_HOME pointing at `homeDir`. Resolves once auth.json holds a
 * fresh login, or rejects with GrokCliMissingError / GrokLoginCancelledError.
 */
export async function runGrokLoginSession(
  homeDir: string,
  deps: GrokLoginSessionDeps,
  callbacks: GrokLoginSessionCallbacks = {}
): Promise<{ email: string | null; userId: string | null; teamId: string | null }> {
  const command = await deps.resolveCommand('grok')
  if (!command) {
    throw new GrokCliMissingError()
  }
  mkdirSync(homeDir, { recursive: true, mode: 0o700 })

  const env = await withCliRuntimeOnPathAsync(command, {
    ...process.env,
    GROK_HOME: homeDir
  })
  const { spawnCmd, spawnArgs } = getSpawnArgsForWindows(command, ['login'])

  const initial = readGrokAuthFileIdentity(homeDir)
  const initialFresh = initial.kind === 'ok' && initial.identity.tokenFresh

  const spawnProcess = deps.spawnProcess ?? spawn
  const child: ChildProcess = spawnProcess(spawnCmd, spawnArgs, {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })

  let cancelled = false
  let settled = false
  let publishedUrl = false
  let output = ''

  const kill = (): void => {
    if (!child.killed) {
      child.kill()
    }
  }

  return await new Promise((resolvePromise, rejectPromise) => {
    const timeoutMs = deps.timeoutMs ?? GROK_LOGIN_TIMEOUT_MS
    const pollIntervalMs = deps.pollIntervalMs ?? 750

    const cleanup = (): void => {
      clearTimeout(timeout)
      clearInterval(poll)
      child.stdout?.removeAllListeners()
      child.stderr?.removeAllListeners()
      child.removeAllListeners()
    }

    const settle = (fn: () => void): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      kill()
      fn()
    }

    // A CLI that keeps running after the browser step (e.g. waiting on stdin) still counts once auth lands.
    const checkAuth = (): {
      email: string | null
      userId: string | null
      teamId: string | null
    } | null => {
      const snapshot = readGrokAuthFileIdentity(homeDir)
      if (snapshot.kind !== 'ok' || !snapshot.identity.tokenFresh) {
        return null
      }
      if (
        initialFresh &&
        initial.kind === 'ok' &&
        initial.identity.expiresAtMs === snapshot.identity.expiresAtMs
      ) {
        // The same still-valid login is present; wait for a genuinely new one.
        return null
      }
      return {
        email: snapshot.identity.email,
        userId: snapshot.identity.userId,
        teamId: snapshot.identity.teamId
      }
    }

    const readStream = (chunk: Buffer): void => {
      output = `${output}${chunk.toString()}`.slice(-MAX_OUTPUT_CHARS)
      if (!publishedUrl) {
        const url = parseGrokLoginAuthUrl(output)
        if (url) {
          publishedUrl = true
          callbacks.onAuthUrl?.(url)
        }
      }
    }
    child.stdout?.on('data', readStream)
    child.stderr?.on('data', readStream)

    const timeout = setTimeout(() => {
      settle(() => rejectPromise(new Error('Grok sign-in took too long. Please try again.')))
    }, timeoutMs)

    const poll = setInterval(() => {
      const auth = checkAuth()
      if (auth) {
        settle(() => resolvePromise(auth))
      }
    }, pollIntervalMs)

    child.on('error', (error: NodeJS.ErrnoException) => {
      settle(() =>
        rejectPromise(
          error.code === 'ENOENT'
            ? new GrokCliMissingError()
            : new Error('Could not start Grok sign-in.')
        )
      )
    })

    child.on('exit', () => {
      const auth = checkAuth()
      if (auth) {
        settle(() => resolvePromise(auth))
        return
      }
      settle(() =>
        rejectPromise(
          cancelled
            ? new GrokLoginCancelledError()
            : new Error('Grok did not finish signing in. Please try again.')
        )
      )
    })

    // Expose cancellation through the child handle marker used by the service.
    const cancel = (): boolean => {
      if (settled) {
        return false
      }
      cancelled = true
      settle(() => rejectPromise(new GrokLoginCancelledError()))
      return true
    }
    ;(child as unknown as { tavroGrokCancel?: () => boolean }).tavroGrokCancel = cancel
    callbacks.setCancel?.(cancel)
  })
}
