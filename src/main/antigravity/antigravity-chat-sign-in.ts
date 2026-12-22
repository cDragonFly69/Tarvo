// Signs agy itself in from Tavro: the host CLI prints Google's link, which only the
// starting client sees, and reads back the code that client pastes. One flow per host. Its login is
// agy's own, the one terminal agy and every Antigravity chat use.

import { randomUUID } from 'node:crypto'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { shieldContext } from '../security/shield/shield-context'
import { withShieldSession } from '../security/shield/shield-session-launch'
import { wrapSpawnWithShield } from '../security/shield/shield-seatbelt-profile'
import { spawnProcess } from '@tavro/process-host'
import { createPosixGroupTermination } from '@tavro/process-host/posix-group-termination'
import { forceTerminateProcessTree } from '@tavro/process-host/process-tree-termination'
import type * as accountTypes from '../../shared/agent-accounts/antigravity/antigravity-account-types'
import { waitForPromiseWithSignal } from '../../shared/concurrency/abort-signal-reason'
import { withTimeout } from '../../shared/concurrency/promise-timeout-fallback'
import { SearchSubprocessLineAccumulator } from '../../shared/process-streams/search-subprocess-lines'
import { antigravityChatSignIn } from './antigravity-chat-account'
import { ANTIGRAVITY_GOOGLE_NETWORK_ERROR } from '../../shared/agent-accounts/antigravity/antigravity-sign-in-sentences'
import { agyLoginFailure, isUnsupportedAgyLoginCommand } from './antigravity-sign-in-failure'
import { AGY_LOGIN_MAX_CHARS, agyLoginAnswer, agyLoginLink } from './antigravity-sign-in-url'

// Google's sign-in page stays usable about this long.
const FLOW_DEADLINE_MS = 300_000
const OUTPUT_TAIL_CHARS = 4_000
const PROCESS_STOP_TIMEOUT_MS = 6_000
const PROCESS_CLOSE_TIMEOUT_MS = 1_000
const NOT_ACTIVE = 'This sign-in is no longer active in this client.'

type Phase = accountTypes.AntigravityChatSignInState['phase']
type Flow = {
  id: string
  owner: string
  intent: accountTypes.AntigravityChatSignInIntent
  ended: AbortController
  done: Promise<void>
  link?: string
  agy?: ChildProcessWithoutNullStreams
  answered?: boolean
  probe?: () => Promise<boolean>
  checking?: boolean
  stopError?: Error
}

export type AntigravityChatSignInHost = {
  /** agy and the environment a chat on agy's own home runs it with. */
  agy(
    signal: AbortSignal
  ): Promise<{ command: string; env: Record<string, string>; probe?: () => Promise<boolean> }>
  /** agy's login changed: whatever vouched for or ran on the previous one reads it again, and an
   *  added account is saved. */
  signedIn(
    intent: accountTypes.AntigravityChatSignInIntent,
    signal: AbortSignal
  ): Promise<void> | void
}

let active: Flow | null = null

const settled = (phase: Phase): boolean =>
  phase !== 'preparing' && phase !== 'starting' && phase !== 'waiting' && phase !== 'verifying'
const running = (current: Flow | null): current is Flow => {
  const shown = antigravityChatSignIn.get().value.flow
  return current !== null && shown?.flowId === current.id && !settled(shown.phase)
}

function publish(
  current: Flow,
  next: Omit<accountTypes.AntigravityChatSignInState, 'flowId'>,
  auth?: accountTypes.AntigravityChatAuth
): void {
  const { value } = antigravityChatSignIn.get()
  const shown = value.flow
  if (shown?.flowId !== current.id || settled(shown.phase)) {
    // A flow nothing shows any more can't be waited on: a settling one still stops agy.
    if (settled(next.phase)) {
      current.ended.abort()
    }
    return
  }
  const flow = { ...next, flowId: current.id, owner: current.owner, intent: current.intent }
  antigravityChatSignIn.set({ auth: auth ?? value.auth, flow })
  if (settled(next.phase)) {
    current.ended.abort()
  }
}

export function startAntigravityChatSignIn(
  host: AntigravityChatSignInHost,
  owner: string,
  intent: accountTypes.AntigravityChatSignInIntent = 'signIn'
): accountTypes.AntigravityChatSignInStartResult {
  if (active) {
    if (active.owner !== owner) {
      throw new Error('Antigravity sign-in is already in progress in another client.')
    }
    if (!running(active)) {
      throw new Error('The last Antigravity sign-in is still stopping. Try again in a moment.')
    }
    return { flowId: active.id, status: readAntigravityChatSignInStatus(owner) }
  }
  const current: Flow = {
    id: randomUUID(),
    owner,
    intent,
    ended: new AbortController(),
    done: Promise.resolve()
  }
  active = current
  const { value } = antigravityChatSignIn.get()
  antigravityChatSignIn.set({
    ...value,
    flow: { flowId: current.id, owner, intent, phase: 'preparing' }
  })
  current.done = runFlow(current, host)
  return { flowId: current.id, status: readAntigravityChatSignInStatus(owner) }
}

async function runFlow(current: Flow, host: AntigravityChatSignInHost): Promise<void> {
  const { signal } = current.ended
  let deadline: ReturnType<typeof setTimeout> | undefined
  try {
    signal.throwIfAborted()
    const launch = await waitForPromiseWithSignal(host.agy(signal), signal)
    current.probe = launch.probe
    signal.throwIfAborted()
    publish(current, { phase: 'starting' })
    deadline = setTimeout(() => publish(current, { phase: 'expired' }), FLOW_DEADLINE_MS)
    let failure = await logIn(current, launch, ['login', '--no-browser'])
    // Only older agy versions without manual login need ACP. Never replay a challenge.
    if (!current.link && running(current) && failure && isUnsupportedAgyLoginCommand(failure)) {
      failure = await logIn(current, launch, ['acp', '--login'])
    }
    if (signal.aborted || !running(current)) {
      return
    }
    if (failure !== null) {
      publish(current, { phase: 'failed', error: agyLoginFailure(failure) })
      return
    }
    publish(current, { phase: 'verifying' })
    signal.throwIfAborted()
    await waitForPromiseWithSignal(Promise.resolve(host.signedIn(current.intent, signal)), signal)
    if (!signal.aborted && running(current)) {
      publish(current, { phase: 'signedIn' }, 'signedIn')
    }
  } catch (error) {
    if (!current.ended.signal.aborted) {
      console.warn('[antigravity] agy sign-in failed:', error)
      publish(current, {
        phase: 'failed',
        error: error instanceof Error && error.message ? error.message : agyLoginFailure('')
      })
    }
  } finally {
    clearTimeout(deadline)
    current.ended.abort()
    if (active === current && !current.stopError) {
      active = null
    }
  }
}

/** Failure output stays local for classification and must never be published verbatim. */
async function logIn(
  current: Flow,
  { command, env }: Awaited<ReturnType<AntigravityChatSignInHost['agy']>>,
  args: string[]
): Promise<string | null> {
  const { signal } = current.ended
  signal.throwIfAborted()
  return withShieldSession(
    { agent: 'antigravity', accountKey: env.ANTIGRAVITY_HOME },
    async (envOverlay) => {
      const mergedEnv = Object.keys(envOverlay).length > 0 ? { ...env, ...envOverlay } : env
      const wrapped = wrapSpawnWithShield(command, args, mergedEnv, shieldContext.getStore())
      const agy = spawnProcess({
        program: wrapped.file,
        args: wrapped.args,
        env: wrapped.env,
        stdio: 'pipe',
        detached: process.platform !== 'win32'
      })
      current.agy = agy
      const group = createPosixGroupTermination(agy, () => {})
      const exit = Promise.withResolvers<number | null>()
      const closed = Promise.withResolvers<boolean>()
      let hasClosed = false
      agy.once('error', (error) => exit.reject(error))
      agy.once('close', (code) => {
        hasClosed = true
        group.close()
        closed.resolve(true)
        exit.resolve(code)
        if (current.stopError && active === current) {
          active = null
        }
      })
      let tail = ''
      const failed = (error: string): void => publish(current, { phase: 'failed', error })
      const readers = [agy.stdout, agy.stderr].map((stream) => {
        const lines = new SearchSubprocessLineAccumulator(AGY_LOGIN_MAX_CHARS)
        const receive = (line: string): void => receiveLine(current, line)
        stream.on('data', (chunk: Buffer | string) => {
          tail = (tail + chunk.toString()).slice(-OUTPUT_TAIL_CHARS)
          if (!lines.push(chunk, receive)) {
            failed('Antigravity sign-in output exceeded its line limit. Try again.')
          }
        })
        stream.once('end', () => {
          const last = lines.finish()
          if (last !== null) {
            receive(last)
          }
        })
        stream.on('error', () => failed('Could not read Antigravity sign-in output. Try again.'))
        return lines
      })
      agy.stdin.on('error', () => failed('Could not send the Google sign-in code. Try again.'))
      try {
        const code = await waitForPromiseWithSignal(exit.promise, signal)
        return code === 0 ? null : tail
      } finally {
        if (!hasClosed || (signal.aborted && process.platform !== 'win32')) {
          const stopping =
            process.platform === 'win32' ? forceTerminateProcessTree(agy) : group.stop()
          const stopped = await withTimeout(stopping, PROCESS_STOP_TIMEOUT_MS, false)
          const pipesClosed = await withTimeout(closed.promise, PROCESS_CLOSE_TIMEOUT_MS, false)
          if (!stopped || !pipesClosed) {
            current.stopError = new Error('Could not verify that Antigravity sign-in stopped.')
            console.warn('[antigravity]', current.stopError.message)
            agy.kill('SIGKILL')
            if (pipesClosed && active === current) {
              active = null
            }
          }
        }
        readers.forEach((lines) => lines.clear())
      }
    }
  )
}

function receiveLine(current: Flow, line: string): void {
  const link = agyLoginLink(line)
  if (!link || current.ended.signal.aborted) {
    return
  }
  if (current.link) {
    if (link !== current.link) {
      publish(current, {
        phase: 'failed',
        error: 'Antigravity started more than one Google sign-in request.'
      })
    }
    return
  }
  current.link = link
  publish(current, { phase: 'waiting', url: link })
}

function ownFlow(owner: string, flowId: string): Flow {
  const current = active
  if (!running(current) || current.id !== flowId || current.owner !== owner) {
    throw new Error(NOT_ACTIVE)
  }
  return current
}

/** Stops agy and waits for it to exit. */
export async function cancelAntigravityChatSignIn(
  owner: string,
  flowId: string
): Promise<accountTypes.AntigravityChatSignInState | null> {
  const current = ownFlow(owner, flowId)
  publish(current, { phase: 'cancelled' })
  await current.done
  if (current.stopError) {
    throw current.stopError
  }
  return readAntigravityChatSignInStatus(owner).flow
}

/** Hands agy the code, or the address of the page Google landed on, once per flow. */
export async function completeAntigravityChatSignIn(
  owner: string,
  flowId: string,
  pasted: string
): Promise<accountTypes.AntigravityChatSignInState | null> {
  const current = ownFlow(owner, flowId)
  if (current.answered || current.checking) {
    throw new Error('That code was already sent. Wait for Antigravity to finish signing in.')
  }
  if (antigravityChatSignIn.get().value.flow?.phase !== 'waiting' || !current.agy) {
    throw new Error('Wait for the Google sign-in link before you paste a code.')
  }
  const answer = agyLoginAnswer(pasted, current.link ?? '')
  if (!answer) {
    throw new Error(
      'Paste the code Google shows after you sign in, or the address of that page, then try again.'
    )
  }
  if (current.probe) {
    current.checking = true
    try {
      const { signal } = current.ended
      const reachable = await waitForPromiseWithSignal(current.probe(), signal)
      signal.throwIfAborted()
      if (!reachable) {
        throw new Error(ANTIGRAVITY_GOOGLE_NETWORK_ERROR)
      }
    } finally {
      current.checking = false
    }
  }
  current.answered = true
  current.agy.stdin.end(`${answer}\n`)
  publish(current, { phase: 'verifying' })
  return readAntigravityChatSignInStatus(owner).flow
}

export const subscribeAntigravityChatSignIn = (onChange: () => void): (() => void) =>
  antigravityChatSignIn.subscribe(onChange)

/** Hide the flow ID and sign-in link from other clients. */
export function readAntigravityChatSignInStatus(
  owner: string
): accountTypes.AntigravityChatSignInStatus {
  const { value, revision } = antigravityChatSignIn.get()
  if (!value.flow) {
    return { revision, auth: value.auth, flow: null }
  }
  const { owner: starter, ...state } = value.flow
  const { phase, error } = state
  const flow = starter === owner ? state : { flowId: null, phase, ...(error ? { error } : {}) }
  return { revision, auth: value.auth, flow }
}
