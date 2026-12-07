import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { build } from 'vite'

const evidence = import.meta.dirname
const root = resolve(evidence, '../../../../..')
const outDir = join(root, '.cache/fixtures/native-chat-production')
const registry = join(root, 'src/renderer/src/component-fixtures/component-fixture-registry.ts')
const originalGlob = '../**/*.fixture.tsx'
const fixtureGlob = '../components/native-chat/NativeChatLongSession.fixture.tsx'
let narrowed = false
const started = performance.now()
await build({
  configFile: join(root, 'config/vite.fixtures.config.ts'),
  mode: 'production',
  clearScreen: false,
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: true,
    manifest: true,
    reportCompressedSize: false,
    sourcemap: 'hidden'
  },
  plugins: [
    {
      name: 'native-chat-only-fixture-registry',
      enforce: 'pre',
      transform(source, id) {
        if (id !== registry) {
          return undefined
        }
        assert.equal(source.split(originalGlob).length, 2)
        narrowed = true
        return { code: source.replace(originalGlob, fixtureGlob), map: null }
      }
    }
  ]
})
assert.equal(narrowed, true)
const files = readdirSync(outDir, { recursive: true })
  .filter((file) => statSync(join(outDir, file)).isFile())
  .map((file) => {
    const contents = readFileSync(join(outDir, file))
    return {
      file,
      bytes: contents.length,
      sha256: createHash('sha256').update(contents).digest('hex')
    }
  })
const record = {
  date: '2026-12-04',
  node: process.version,
  mode: 'production',
  buildMs: performance.now() - started,
  configuration:
    'Existing Vite fixture config, production build with default minification and React production runtime. Only the diagnostic registry glob is narrowed to NativeChatLongSession; all component source is unchanged. Output is temporary build material; screenshots, CPU profile, results and these content hashes are retained beside this script.',
  fixture: 'native-chat/NativeChatLongSession:longSession',
  files
}
writeFileSync(
  join(evidence, 'long-session-production-build.json'),
  `${JSON.stringify(record, null, 2)}\n`
)
console.log(
  JSON.stringify({
    buildMs: record.buildMs,
    files: files.length,
    bytes: files.reduce((sum, file) => sum + file.bytes, 0)
  })
)
