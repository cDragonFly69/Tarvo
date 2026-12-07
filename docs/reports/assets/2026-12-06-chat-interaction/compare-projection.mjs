import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { build } from 'esbuild'

const evidence = import.meta.dirname
const root = resolve(evidence, '../../../..')
const shared = 'src/shared/agent-session/view/'
const sourceFiles = [
  'structured-agent-session-message-stream.ts',
  'structured-agent-session-message-projection.ts'
]
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
async function load(before) {
  const bundled = await build({
    stdin: {
      contents: `export { createStructuredAgentSessionMessageProjection as create } from './${shared}structured-agent-session-message-stream'; export { projectStructuredAgentSessionMessages as full } from './${shared}structured-agent-session-message-projection'; export { projectStructuredItemsToNativeChat as rows } from './${shared}structured-agent-session-projection'; export { agentJournalSubmissionKey as key } from './src/shared/agent-session/journal/agent-session-journal-item-key'; export { nativeChatStructuredStopControls as stop } from './src/renderer/src/components/native-chat/session/structured/writes/native-chat-structured-stop-controls';`,
      resolveDir: root,
      loader: 'ts'
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    plugins: before
      ? [
          {
            name: 'task-baseline',
            setup(builder) {
              builder.onLoad(
                { filter: /structured-agent-session-message-(stream|projection)\.ts$/ },
                (args) => ({
                  contents: readFileSync(
                    join(evidence, 'baseline', `${basename(args.path)}.txt`),
                    'utf8'
                  ),
                  loader: 'ts',
                  resolveDir: dirname(args.path)
                })
              )
            }
          }
        ]
      : []
  })
  return import(
    `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`
  )
}
const before = await load(true)
const after = await load(false)
const row = (id, sequence, text) => ({
  itemId: id,
  sequence,
  revision: 1,
  observedAt: sequence,
  body: { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text }] }
})
const items = Array.from({ length: 8192 }, (_, index) =>
  row(`row-${index}`, index + 1, 'Recorded conversation')
)
const submissions = []
const send = {
  clientMessageId: 'local-send',
  queuedAt: 9000,
  phase: 'sending',
  body: {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: 'Continue with the next step' }]
  }
}
const percentile = (samples, fraction) =>
  [...samples].sort((a, b) => a - b)[Math.floor((samples.length - 1) * fraction)]
function measure(api) {
  let visits = 0
  const project = api.create((input) => {
    visits += input.length
    return api.rows(input)
  })
  const empty = []
  project(items, empty, submissions)
  visits = 0
  const durations = []
  const hashes = []
  for (let cycle = 0; cycle < 25; cycle++) {
    for (const optimistic of [
      [send],
      [{ ...send, issued: true }],
      [{ ...send, phase: 'recorded' }],
      empty
    ]) {
      const at = performance.now()
      const output = project(items, optimistic, submissions)
      durations.push(performance.now() - at)
      hashes.push(hash(output))
    }
  }
  return {
    updates: durations.length,
    historyRowsProjected: visits,
    medianMs: percentile(durations, 0.5),
    p95Ms: percentile(durations, 0.95),
    outputHash: hash(hashes)
  }
}
const baseline = measure(before)
const changed = measure(after)
assert.equal(changed.outputHash, baseline.outputHash)
assert.equal(changed.historyRowsProjected, 0)
const project = after.create()
const cases = []
let currentItems = items
let currentSubmissions = []
function check(name, optimistic) {
  const actual = project(currentItems, optimistic, currentSubmissions)
  assert.deepEqual(actual, after.full(currentItems, optimistic, currentSubmissions), name)
  cases.push({ name, outputHash: hash(actual) })
}
check('initial history', [])
check('sending echo', [send])
check('send metadata only', [{ ...send, issued: true }])
check('unconfirmed echo', [{ ...send, phase: 'unconfirmed' }])
check('recorded echo', [{ ...send, phase: 'recorded', afterSequence: 8192 }])
check('send during stop', [{ ...send, sentWhileStopping: true }])
const latestEcho = [send]
check('before append', latestEcho)
currentItems = [...items, row('extra-reply', 8193, 'An unrelated reply')]
check('independent appended row', latestEcho)
check('echo update after incremental append', [{ ...send, phase: 'recorded' }])
currentItems = [
  ...currentItems,
  { ...row(after.key(send.clientMessageId), 8194, 'Continue with the next step'), body: send.body }
]
currentSubmissions = [
  {
    clientMessageId: send.clientMessageId,
    fence: 1,
    payloadFingerprint: 'same',
    dispatchState: 'pending',
    providerItemId: null,
    reason: null,
    submittedAt: 9000,
    resolvedAt: null
  }
]
check('host publication supersedes echo', [send])
check('host pending metadata update', [{ ...send, phase: 'recorded' }])
currentSubmissions = [
  {
    ...currentSubmissions[0],
    dispatchState: 'rejected',
    rejection: { kind: 'usageReserveReached', neverReachedAgent: true },
    reason: 'Quota reserve reached.',
    resolvedAt: 9010
  }
]
check('known rejection', [send])
check('withdraw rejected echo', [])
const control = after.stop(
  {
    canStop: false,
    stopPressed: true,
    stop: async () => {},
    queuedMessages: {},
    sendsQueue: false,
    queueSendsNext: false
  },
  false
)
assert.equal(control.stopping, true)
assert.equal(control.composer.isWorking, true)
assert.equal(control.composer.isStopping, true)
assert.equal(control.composer.onStop, undefined)
const record = {
  node: process.version,
  historyRows: items.length,
  baseline,
  changed,
  identicalOutput: true,
  cases,
  stopAcknowledgementGap: 'passed',
  sources: Object.fromEntries(
    sourceFiles.map((file) => [
      file,
      {
        baselineSha256: createHash('sha256')
          .update(readFileSync(join(evidence, 'baseline', `${file}.txt`)))
          .digest('hex'),
        changedSha256: createHash('sha256')
          .update(readFileSync(join(root, shared, file)))
          .digest('hex')
      }
    ])
  )
}
writeFileSync(join(evidence, 'projection-results.json'), `${JSON.stringify(record, null, 2)}\n`)
console.log(
  JSON.stringify({
    baseline,
    changed,
    correctnessCases: cases.length,
    stopAcknowledgementGap: true
  })
)
