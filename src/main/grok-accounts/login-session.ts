import type { ChildProcess } from 'node:child_process'
import { spawnProcess as spawnHostProcess } from '@tavro/process-host'
import { withCliRuntimeOnPathAsync } from '../../shared/shell/command-resolution/node-cli-command-async-resolution'
import { GROK_LOGIN_TIMEOUT_MS } from '../../shared/agent-accounts/grok/grok-managed-accounts'
import { readGrokAuthFileIdentity } from './auth-file'
import { assertRealGrokLoginHome } from './managed-home'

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
  spawnProcess?: (
    command: string,
    args: string[],
    options: { env: NodeJS.ProcessEnv }
  ) => ChildProcess
  /** First auth.json check delay; later checks back off, and CLI output triggers one directly. */
  pollIntervalMs?: number
  timeoutMs?: number
}

const MAX_OUTPUT_CHARS = 4_000
const MAX_AUTH_CHECK_DELAY_MS = 3_000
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
  callbacks: GrokLoginSessionCallbacks = {},
  /** Checked before spawn and again immediately after, so a cancel during startup still wins. */
  isCancelled: () => boolean = () => false
): Promise<{ email: string | null; userId: string | null; teamId: string | null }> {
  let child: ChildProcess | null = null
  let cancelled = false
  const cancelledNow = (): boolean => cancelled || isCancelled()
  const killChild = (): void => {
    if (child && !child.killed) {
      child.kill()
    }
  }
  // Register before the first await so cancel during command lookup is remembered.
  const cancel = (): boolean => {
    cancelled = true
    killChild()
    return true
  }
  callbacks.setCancel?.(cancel)

  const command = await deps.resolveCommand('grok')
  if (cancelledNow()) {
    throw new GrokLoginCancelledError()
  }
  if (!command) {
    throw new GrokCliMissingError()
  }
  await assertRealGrokLoginHome(homeDir)
  if (cancelledNow()) {
    throw new GrokLoginCancelledError()
  }

  const env = await withCliRuntimeOnPathAsync(command, {
    ...process.env,
    GROK_HOME: homeDir
  })
  if (cancelledNow()) {
    throw new GrokLoginCancelledError()
  }

  const initial = await readGrokAuthFileIdentity(homeDir)
  const initialFresh = initial.kind === 'ok' && initial.identity.tokenFresh
  if (cancelledNow()) {
    throw new GrokLoginCancelledError()
  }

  child = deps.spawnProcess
    ? deps.spawnProcess(command, ['login'], { env })
    : spawnHostProcess({
        program: command,
        args: ['login'],
        env,
        stdio: ['ignore', 'pipe', 'pipe']
      })
  child.on('error', () => {
    /* attached before the cancel check so a killed child cannot raise an unhandled error */
  })
  if (cancelledNow()) {
    killChild()
    throw new GrokLoginCancelledError()
  }
  const activeChild = child

  let settled = false
  let publishedUrl = false
  let output = ''

  const kill = (): void => {
    killChild()
  }

  return await new Promise((resolvePromise, rejectPromise) => {
    const timeoutMs = deps.timeoutMs ?? GROK_LOGIN_TIMEOUT_MS
    const pollIntervalMs = deps.pollIntervalMs ?? 750

    const cleanup = (): void => {
      clearTimeout(timeout)
      clearTimeout(poll)
      activeChild.stdout?.removeAllListeners()
      activeChild.stderr?.removeAllListeners()
      activeChild.removeAllListeners()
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
    const checkAuth = async (): Promise<{
      email: string | null
      userId: string | null
      teamId: string | null
    } | null> => {
      const snapshot = await readGrokAuthFileIdentity(homeDir)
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

    const settleIfSignedIn = async (): Promise<void> => {
      const auth = settled ? null : await checkAuth()
      if (auth) {
        settle(() => resolvePromise(auth))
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
      void settleIfSignedIn()
    }
    activeChild.stdout?.on('data', readStream)
    activeChild.stderr?.on('data', readStream)

    const timeout = setTimeout(() => {
      settle(() => rejectPromise(new Error('Grok sign-in took too long. Please try again.')))
    }, timeoutMs)

    let poll: ReturnType<typeof setTimeout> | undefined
    const scheduleAuthCheck = (delayMs: number): void => {
      poll = setTimeout(() => {
        void settleIfSignedIn().then(() => {
          if (!settled) {
            scheduleAuthCheck(Math.min(delayMs * 1.5, MAX_AUTH_CHECK_DELAY_MS))
          }
        })
      }, delayMs)
    }
    scheduleAuthCheck(pollIntervalMs)

    activeChild.on('error', (error: NodeJS.ErrnoException) => {
      settle(() =>
        rejectPromise(
          error.code === 'ENOENT'
            ? new GrokCliMissingError()
            : new Error('Could not start Grok sign-in.')
        )
      )
    })

    const settleAfterExit = async (): Promise<void> => {
      const auth = await checkAuth()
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
    }
    activeChild.on('exit', () => void settleAfterExit())

    // Expose cancellation through the child handle marker used by the service.
    const cancel = (): boolean => {
      if (settled) {
        return false
      }
      cancelled = true
      settle(() => rejectPromise(new GrokLoginCancelledError()))
      return true
    }
    ;(activeChild as unknown as { tavroGrokCancel?: () => boolean }).tavroGrokCancel = cancel
    callbacks.setCancel?.(cancel)
  })
}
