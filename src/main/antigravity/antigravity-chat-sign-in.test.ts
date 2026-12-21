import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChildProcess } from 'node:child_process'
import * as processHost from '@tavro/process-host'
import { AntigravitySignInSentence, antigravityChatSignIn } from './antigravity-chat-account'
import {
  cancelAntigravityChatSignIn,
  completeAntigravityChatSignIn,
  readAntigravityChatSignInStatus,
  startAntigravityChatSignIn,
  subscribeAntigravityChatSignIn,
  type AntigravityChatSignInHost
} from './antigravity-chat-sign-in'
import type { AntigravityChatSignInState } from '../../shared/agent-accounts/antigravity/antigravity-account-types'

const OWNER = 'synthetic-sign-in-client'
const LINK =
  'https://accounts.google.com/o/oauth2/auth?response_type=code&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&state=synthetic-flow'
const CALLBACK = 'https://antigravity.google/oauth-callback?code=fake&state=synthetic-flow'
const spawn = processHost.spawnProcess
const children: { child: ChildProcess; closed: Promise<void> }[] = []
let observeChild: ((child: ChildProcess) => void) | undefined

const state = () => readAntigravityChatSignInStatus(OWNER)
const turn = () => new Promise<void>((resolve) => setImmediate(resolve))

beforeEach(() => {
  antigravityChatSignIn.set({ auth: 'unknown', flow: null })
  observeChild = undefined
  vi.spyOn(processHost, 'spawnProcess').mockImplementation((spec) => {
    const child = spawn(spec)
    children.push({ child, closed: new Promise((resolve) => child.once('close', () => resolve())) })
    observeChild?.(child)
    return child
  })
})

afterEach(async () => {
  vi.useRealTimers()
  const flow = state().flow
  if (flow?.flowId && ['preparing', 'starting', 'waiting', 'verifying'].includes(flow.phase)) {
    await cancelAntigravityChatSignIn(OWNER, flow.flowId)
  }
  for (const { child } of children) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
    }
  }
  await Promise.all(children.splice(0).map(({ closed }) => closed))
  await turn()
  vi.restoreAllMocks()
})

function phase(expected: AntigravityChatSignInState['phase']): Promise<void> {
  if (state().flow?.phase === expected) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const dispose = subscribeAntigravityChatSignIn(() => {
      if (state().flow?.phase === expected) {
        dispose()
        resolve()
      }
    })
  })
}

function fakeCli(program: string): Awaited<ReturnType<AntigravityChatSignInHost['agy']>> {
  // This process never loads agy, user configuration, credentials, or a network client.
  const source = `process.stdin.resume();setTimeout(()=>process.exit(88),10000);${program};await new Promise(()=>{});`
  return {
    command: process.execPath,
    env: { NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(source)}` }
  }
}

function start(program: string, signedIn: AntigravityChatSignInHost['signedIn'] = () => {}) {
  return startAntigravityChatSignIn({ agy: async () => fakeCli(program), signedIn }, OWNER)
}

const readsCode = `process.stdout.write(${JSON.stringify(`${LINK}\n`)});process.stdin.once('data',chunk=>process.exit(chunk.toString().trim()===${JSON.stringify(CALLBACK)}?0:4));`

it('uses one manual Google challenge when unified sessions reject ACP login', async () => {
  const flow = start(`
    if (process.argv.includes('--login')) {
      process.stderr.write("Error: unified Google session is active; run 'agy login' to sign in again")
      process.exit(1)
    }
    if (!process.argv.includes('--no-browser')) process.exit(2)
    ${readsCode}
  `)
  await phase('waiting')
  await completeAntigravityChatSignIn(OWNER, flow.flowId, CALLBACK)
  await phase('signedIn')
  expect(state().auth).toBe('signedIn')
})

it('never starts another login after disclosing a challenge', async () => {
  start(`
    process.stdout.write(${JSON.stringify(`${LINK}\n`)})
    process.stderr.write('unified Google session is active')
    process.exit(1)
  `)
  await phase('failed')
  expect(children).toHaveLength(1)
  expect(state().flow?.error).not.toContain('unified Google session')
})

it('keeps a challenge usable after a failed proxy check and blocks duplicate submissions', async () => {
  const first = Promise.withResolvers<boolean>()
  let probe = first.promise
  const flow = startAntigravityChatSignIn(
    {
      agy: async () => ({ ...fakeCli(readsCode), probe: () => probe }),
      signedIn: () => {}
    },
    OWNER
  )
  await phase('waiting')
  const send = () => completeAntigravityChatSignIn(OWNER, flow.flowId, CALLBACK)
  const pending = send()
  await expect(send()).rejects.toThrow('already sent')
  first.resolve(false)
  await expect(pending).rejects.toThrow('Could not connect to Google')
  expect(state().flow?.phase).toBe('waiting')
  probe = Promise.resolve(true)
  await send()
  await phase('signedIn')
  expect(children).toHaveLength(1)
})

it('cancels preparation even when the shared runtime promise ignores abort', async () => {
  vi.useFakeTimers()
  const preparing = Promise.withResolvers<Awaited<ReturnType<AntigravityChatSignInHost['agy']>>>()
  const first = startAntigravityChatSignIn(
    { agy: () => preparing.promise, signedIn: () => {} },
    OWNER
  )
  await vi.advanceTimersByTimeAsync(300_000)
  expect(state().flow?.phase).toBe('preparing')
  await cancelAntigravityChatSignIn(OWNER, first.flowId)
  preparing.resolve(fakeCli('process.exit(0)'))
  vi.useRealTimers()
  await turn()
  expect(state()).toMatchObject({ auth: 'unknown', flow: { phase: 'cancelled' } })
  const next = startAntigravityChatSignIn(
    { agy: () => new Promise(() => {}), signedIn: () => {} },
    OWNER
  )
  expect(next.flowId).not.toBe(first.flowId)
  await cancelAntigravityChatSignIn(OWNER, next.flowId)
})

it('never saves a cancelled login when the CLI handles TERM by exiting successfully', async () => {
  let savedAccount: string | null = null
  const flow = start(
    `process.once('SIGTERM',()=>process.exit(0));process.stdout.write(${JSON.stringify(`${LINK}\n`)});`,
    () => {
      savedAccount = 'new-account'
    }
  )
  await phase('waiting')
  await cancelAntigravityChatSignIn(OWNER, flow.flowId)
  expect(state()).toMatchObject({ auth: 'unknown', flow: { phase: 'cancelled' } })
  expect(savedAccount).toBeNull()
})

it.skipIf(process.platform === 'win32')('reaps a login process that ignores TERM', async () => {
  vi.useFakeTimers()
  const flow = start(
    `process.on('SIGTERM',()=>{});process.stdout.write(${JSON.stringify(`${LINK}\n`)});`
  )
  await phase('waiting')
  const cancelled = cancelAntigravityChatSignIn(OWNER, flow.flowId)
  await vi.advanceTimersByTimeAsync(2_000)
  await cancelled
  expect(children[0].child.signalCode).toBe('SIGKILL')
  expect(state().flow?.phase).toBe('cancelled')
})

it('expires authorization without publishing or saving a late successful exit', async () => {
  vi.useFakeTimers()
  let savedAccount: string | null = null
  start(
    `process.once('SIGTERM',()=>process.exit(0));process.stdout.write(${JSON.stringify(`${LINK}\n`)});`,
    () => {
      savedAccount = 'new-account'
    }
  )
  await phase('waiting')
  await vi.advanceTimersByTimeAsync(300_000)
  await children[0].closed
  vi.useRealTimers()
  await turn()
  expect(state()).toMatchObject({ auth: 'unknown', flow: { phase: 'expired' } })
  expect(savedAccount).toBeNull()
})

it('parses each output stream independently, including its final unterminated line', async () => {
  const half = Math.floor(LINK.length / 2)
  observeChild = (child) => {
    child.stdout?.once('data', () => child.stdin?.write('continue stdout\n'))
    child.stderr?.once('data', () => child.stdin?.write('continue stderr\n'))
  }
  const flow = start(
    `let step=0;process.stdin.on('data',chunk=>{if(step++===0){process.stderr.write('diagnostic\\n')}else if(step===2){process.stdout.end(${JSON.stringify(LINK.slice(half))})}else{process.exit(chunk.toString().trim()===${JSON.stringify(CALLBACK)}?0:4)}});process.stdout.write(${JSON.stringify(LINK.slice(0, half))});`
  )
  await phase('waiting')
  expect(state().flow?.url).toBe(LINK)
  await completeAntigravityChatSignIn(OWNER, flow.flowId, CALLBACK)
  await phase('signedIn')
  expect(state().auth).toBe('signedIn')
})

it('waits for durable account verification and keeps its failure visible', async () => {
  const saving = Promise.withResolvers<void>()
  const entered = Promise.withResolvers<AbortSignal>()
  const flow = start(readsCode, async (_, signal) => {
    entered.resolve(signal)
    await saving.promise
  })
  await phase('waiting')
  await expect(
    completeAntigravityChatSignIn(OWNER, flow.flowId, CALLBACK.replace('synthetic-flow', 'stale'))
  ).rejects.toThrow('Paste the code')
  await completeAntigravityChatSignIn(OWNER, flow.flowId, CALLBACK)
  const signal = await entered.promise
  expect(state()).toMatchObject({ auth: 'unknown', flow: { phase: 'verifying' } })
  expect(signal.aborted).toBe(false)
  saving.reject(new AntigravitySignInSentence('Synthetic account persistence failed.'))
  await phase('failed')
  expect(state()).toMatchObject({
    auth: 'unknown',
    flow: { phase: 'failed', error: 'Synthetic account persistence failed.' }
  })
})

it('reports authorization-code exchange deadlines as network failures without saving an account', async () => {
  let saved = false
  start(
    `process.stderr.write('Post "https://oauth2.googleapis.com/token": context deadline exceeded');process.exit(1);`,
    () => {
      saved = true
    }
  )
  await phase('failed')
  expect(state()).toMatchObject({
    auth: 'unknown',
    flow: {
      phase: 'failed',
      error:
        'Could not connect to Google. Check your network connection or proxy, then try signing in again.'
    }
  })
  expect(saved).toBe(false)
})

it('aborts account verification and ignores its late completion', async () => {
  const saving = Promise.withResolvers<void>()
  const entered = Promise.withResolvers<AbortSignal>()
  let savedAccount: string | null = null
  const flow = start(readsCode, async (_, signal) => {
    entered.resolve(signal)
    await saving.promise
    signal.throwIfAborted()
    savedAccount = 'new-account'
  })
  await phase('waiting')
  await completeAntigravityChatSignIn(OWNER, flow.flowId, CALLBACK)
  const signal = await entered.promise
  await cancelAntigravityChatSignIn(OWNER, flow.flowId)
  expect(signal.aborted).toBe(true)
  saving.resolve()
  await turn()
  expect(savedAccount).toBeNull()
  expect(state()).toMatchObject({ auth: 'unknown', flow: { phase: 'cancelled' } })
})

it('stops on an oversized unfinished output line', async () => {
  start("process.stdout.write('x'.repeat(16_385))")
  await phase('failed')
  await children[0].closed
  expect(state()).toMatchObject({ auth: 'unknown', flow: { phase: 'failed' } })
})
