// Run with node --import tsx. Only the idle sweep is under test. Each provider is an idle Node process.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { spawnProcess } from '@tavro/process-host'

const require = createRequire(import.meta.url)
const {
  StructuredAgentSessionIdleSweep,
  STRUCTURED_AGENT_SESSION_IDLE_MS
} = require('../../../../src/main/native-chat/agent-session-wire/termination/structured-agent-session-idle-sweep.ts')

const probe = `
  process.stdin.on('data', () => console.log(process.memoryUsage.rss()))
  process.stdin.on('end', () => process.exit(0))
`

function launch() {
  const child = spawnProcess({ program: process.execPath, args: ['-e', probe] })
  const closed = once(child, 'close')
  return {
    async rss() {
      const reply = once(child.stdout, 'data')
      child.stdin.write('?')
      const bytes = Number((await reply)[0])
      assert.ok(bytes > 0)
      return bytes
    },
    async stop() {
      child.stdin.end()
      assert.equal((await closed)[0], 0)
    }
  }
}

async function measure() {
  const blocked = Promise.withResolvers()
  const children = new Map()
  const sessions = Object.assign(new Map(), {
    lastActivityAt: () => 0,
    touch: (id) => assert.equal(id, 'busy')
  })
  const errors = []
  let now = 0
  const sweep = new StructuredAgentSessionIdleSweep({
    sessions,
    now: () => now,
    isDisposed: () => false,
    serialize: async (id, work) => {
      if (id === 'blocked') {
        await blocked.promise
      }
      return work()
    },
    deliveryActive: (id) => id === 'busy',
    childWorkOpen: () => false,
    hasOpenDispatch: () => false,
    providerHoldsDispatch: () => false,
    confirmIdle: async () => 'idle',
    stopAgent: async (id) => {
      await children.get(id).stop()
      children.delete(id)
    },
    closeConversation: async (id) => sessions.delete(id),
    logger: { warn: (_, { error }) => errors.push(error) }
  })
  function add(id) {
    children.set(id, launch())
    sessions.set(id, {
      child: { phase: 'running' },
      journal: {
        reads: { input: async () => ({ submissions: [] }) },
        readWork: async () => ({ activeTurn: false, actionablePrompt: false })
      }
    })
  }
  async function sample() {
    const rss = await Promise.all(Array.from(children.values(), (child) => child.rss()))
    return { live: [...children.keys()], rssBytes: rss.reduce((a, b) => a + b, 0) }
  }
  try {
    add('blocked')
    const first = sweep.tick()
    for (const id of ['busy', 'idle1', 'idle2', 'idle3', 'idle4']) {
      add(id)
    }
    const initial = await sample()
    now = STRUCTURED_AGENT_SESSION_IDLE_MS
    await sweep.tick()
    const overdue = await sample()
    assert.ok(children.has('busy') && children.has('blocked'))
    blocked.resolve()
    await first
    await sweep.tick()
    assert.deepEqual(errors, [])
    assert.deepEqual([...children.keys()], ['busy'])
    return { initial, overdue, unblocked: await sample() }
  } finally {
    blocked.resolve()
    sweep.dispose()
    await Promise.all(Array.from(children.values(), (child) => child.stop()))
  }
}

const rounds = []
for (let round = 0; round < 3; round++) {
  rounds.push(await measure())
}
console.log(JSON.stringify({ node: process.version, platform: process.platform, rounds }, null, 2))
