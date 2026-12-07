import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, basename, resolve } from 'node:path'
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping'

const evidence = import.meta.dirname
const prefix = process.argv[2] ?? 'long-session-production'
const profile = JSON.parse(readFileSync(join(evidence, `${prefix}.cpuprofile`)))
const resultName = prefix.endsWith('before-fold')
  ? `${prefix}-results.json`
  : `${prefix}-ui-results.json`
const ui = JSON.parse(readFileSync(join(evidence, resultName)))
const build = resolve(evidence, '../../../../../.cache/fixtures/native-chat-production/assets')
const maps = new Map()
const frames = new Map()
const parents = new Map()
for (const node of profile.nodes) {
  for (const child of node.children ?? []) {
    parents.set(child, node.id)
  }
  const frame = node.callFrame
  const mapPath = join(build, `${basename(frame.url)}.map`)
  let source = frame.url
  let line = frame.lineNumber + 1
  let name = frame.functionName
  if (frame.url && frame.lineNumber >= 0 && existsSync(mapPath)) {
    let map = maps.get(mapPath)
    if (!map) {
      map = new TraceMap(JSON.parse(readFileSync(mapPath)))
      maps.set(mapPath, map)
    }
    const original = originalPositionFor(map, { line, column: frame.columnNumber })
    if (original.source) {
      source = original.source.replace(/^.*?(?=src\/|node_modules\/)/, '')
      line = original.line
      name = original.name ?? name
    }
  }
  frames.set(node.id, { name, source, line, key: `${name || '(anonymous)'} ${source}:${line}` })
}
const rank = (sum) =>
  [...sum]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([frame, us]) => ({ frame, ms: us / 1000 }))
const phases = ui.phases.map((phase) => {
  assert.ok(phase.cdpEndSeconds > phase.cdpStartSeconds)
  let time = profile.startTime
  let fixtureGenerationUs = 0
  let nativeChatUs = 0
  const self = new Map()
  const inclusive = new Map()
  for (let index = 0; index < profile.samples.length; index++) {
    const duration = profile.timeDeltas[index]
    time += duration
    if (time < phase.cdpStartSeconds * 1e6 || time > phase.cdpEndSeconds * 1e6) {
      continue
    }
    const id = profile.samples[index]
    const leaf = frames.get(id)
    self.set(leaf.key, (self.get(leaf.key) ?? 0) + duration)
    const stack = new Map()
    for (let at = id; at !== undefined; at = parents.get(at)) {
      const frame = frames.get(at)
      stack.set(frame.key, frame)
    }
    for (const key of stack.keys()) {
      inclusive.set(key, (inclusive.get(key) ?? 0) + duration)
    }
    if (
      [...stack.values()].some(
        (frame) =>
          frame.source.endsWith('NativeChatLongSession.fixture.tsx') &&
          frame.line >= 22 &&
          frame.line <= 39
      )
    ) {
      fixtureGenerationUs += duration
    }
    if (
      [...stack.values()].some(
        (frame) =>
          /src\/(renderer\/src\/components|shared)\/native-chat\//.test(frame.source) &&
          !frame.source.endsWith('.fixture.tsx')
      )
    ) {
      nativeChatUs += duration
    }
  }
  return {
    phase: phase.name,
    fixtureGenerationSampleMs: fixtureGenerationUs / 1000,
    nativeChatSampleMs: nativeChatUs / 1000,
    fixtureJournalMs: phase.fixtureJournalMs,
    self: rank(self),
    inclusive: rank(inclusive)
  }
})
const record = {
  methodology:
    'CDP CPU samples restricted to the recorded per-phase monotonic timestamp bounds, mapped using hidden production JS sourcemaps. Self time and inclusive time are sampled, not exact wall-clock attribution; inclusive entries overlap. fixtureGenerationSampleMs counts stacks inside the fixture journal generator, while nativeChatSampleMs counts stacks inside production NativeChat. Explicit HeapProfiler GC between phases is excluded. Tailwind reported a CSS sourcemap warning; only JS maps are used here.',
  hasJsxDevFrame: profile.nodes.some((node) => node.callFrame.functionName.includes('jsxDEV')),
  phases
}
writeFileSync(join(evidence, `${prefix}-attribution.json`), `${JSON.stringify(record, null, 2)}\n`)
console.log(
  JSON.stringify(
    {
      hasJsxDevFrame: record.hasJsxDevFrame,
      phases: phases.map(
        ({
          phase,
          fixtureGenerationSampleMs,
          nativeChatSampleMs,
          fixtureJournalMs,
          inclusive
        }) => ({
          phase,
          fixtureGenerationSampleMs,
          nativeChatSampleMs,
          fixtureJournalMs,
          inclusive: inclusive.slice(0, 8)
        })
      )
    },
    null,
    2
  )
)
