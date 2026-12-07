import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { build } from 'vite'

const evidence = import.meta.dirname
const root = resolve(evidence, '../../../..')
const registry = join(root, 'src/renderer/src/component-fixtures/component-fixture-registry.ts')
const fixtures = [
  '../components/native-chat/NativeChatConversationFlow.fixture.tsx',
  '../components/native-chat/composer/controls/NativeChatPauseResume.fixture.tsx'
]
const start = performance.now()
const files = new Map()
let narrowed = false
await build({
  configFile: join(root, 'config/vite.fixtures.config.ts'),
  mode: 'production',
  logLevel: 'warn',
  build: {
    outDir: join(root, '.cache/fixtures/chat-interaction-production'),
    emptyOutDir: true,
    reportCompressedSize: false
  },
  plugins: [
    {
      name: 'chat-interaction-evidence',
      enforce: 'pre',
      transform(source, id) {
        if (id.startsWith(join(root, 'src/')) && !id.includes('?')) {
          files.set(id, createHash('sha256').update(source).digest('hex'))
        }
        if (id !== registry) {
          return undefined
        }
        const glob = /(['"])\.\.\/\*\*\/\*\.fixture\.tsx\1/g
        assert.equal([...source.matchAll(glob)].length, 1)
        narrowed = true
        return { code: source.replace(glob, JSON.stringify(fixtures)), map: null }
      }
    }
  ]
})
assert.equal(narrowed, true)
const record = {
  node: process.version,
  mode: 'production',
  elapsedMs: performance.now() - start,
  fixtures,
  sourceFiles: files.size,
  sources: Object.fromEntries(
    [...files]
      .filter(([file]) =>
        /structured-agent-session-message-(stream|projection)|use-native-chat-paused-continuation|NativeChatComposerPrimaryButton|NativeChatComposerActions|NativeChatConversationFlow/.test(
          file
        )
      )
      .map(([file]) => [
        file.slice(root.length + 1),
        createHash('sha256').update(readFileSync(file)).digest('hex')
      ])
  )
}
writeFileSync(join(evidence, 'production-build.json'), `${JSON.stringify(record, null, 2)}\n`)
console.log(JSON.stringify(record))
