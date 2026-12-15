// Run with node --expose-gc --import tsx. Retain the production projector, not its prior outputs.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { setImmediate } from 'node:timers/promises'
import { runProcessSync } from '@tavro/process-host'

const require = createRequire(import.meta.url)
const {
  createNativeChatMessageListProjection
} = require('../../../../src/renderer/src/components/native-chat/conversation/projection/native-chat-message-list-projection.ts')
const bytesPerRevision = 32 * 1024
const head = {
  id: 'head',
  role: 'assistant',
  timestamp: 1,
  source: 'transcript',
  journalPosition: { sequence: 1, index: 0 },
  blocks: [{ type: 'text', text: 'Working' }]
}
const call = { type: 'tool-call', name: 'Read', input: {}, callId: 'call', state: 'running' }

function revision(index) {
  const bytes = Buffer.alloc(bytesPerRevision, 65 + (index % 26))
  bytes.write(String(index))
  return {
    ...head,
    id: 'tool',
    timestamp: 2,
    journalPosition: { sequence: 2, index: 0 },
    blocks: [
      call,
      { type: 'tool-result', output: bytes.toString(), callId: 'call', isError: false }
    ]
  }
}

async function memory() {
  await setImmediate()
  global.gc()
  const { heapUsed, rss } = process.memoryUsage()
  return { heapUsed, rss }
}

async function measure(count) {
  const project = createNativeChatMessageListProjection()
  const digest = createHash('sha256')
  project([head, revision(0)])
  const initial = await memory()
  const samples = []
  for (let index = 1; index <= count; index++) {
    const tool = revision(index)
    const { conversation } = project([head, tool])
    assert.equal(conversation.length, 1)
    const output = conversation[0].blocks.at(-1).output
    assert.equal(output, tool.blocks[1].output)
    digest.update(output)
    if (index % 500 === 0) {
      const { heapUsed, rss } = await memory()
      samples.push({ index, retainedHeapBytes: heapUsed - initial.heapUsed, rss })
    }
  }
  assert.equal(project([head, revision(count)]).conversation.length, 1)
  return { initial, samples, digest: digest.digest('hex') }
}

if (process.argv.includes('--sample')) {
  await measure(100)
  await memory()
  console.log(JSON.stringify(await measure(2000)))
} else {
  const rounds = Array.from({ length: 3 }, () => {
    const child = runProcessSync({
      program: process.execPath,
      args: ['--expose-gc', '--import', 'tsx', process.argv[1], '--sample'],
      timeoutMs: 15_000
    })
    assert.equal(child.code, 0, child.stderr)
    return JSON.parse(child.stdout)
  })
  console.log(JSON.stringify({ node: process.version, bytesPerRevision, rounds }, null, 2))
}
