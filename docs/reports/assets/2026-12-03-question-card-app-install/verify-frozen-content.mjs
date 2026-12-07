// Reuse the frozen-build verifier from the model-picker-fidelity report.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { extractFile } from '@electron/asar'

const app = path.resolve(process.argv[2])
const manifest = JSON.parse(
  readFileSync(process.argv[3] ?? new URL('./build-manifest.json', import.meta.url), 'utf8')
)
const archive = path.join(app, 'Contents/Resources/app.asar')
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const counts = {}
for (const [file, expected] of Object.entries(manifest.files)) {
  const content = file.startsWith('out/renderer/')
    ? readFileSync(path.join(app, 'Contents/Resources/app.asar.unpacked', file))
    : extractFile(archive, file)
  assert.equal(hash(content), expected, `Packaged file differs from frozen build: ${file}`)
  const group = file.split('/').slice(0, 2).join('/')
  counts[group] = (counts[group] ?? 0) + 1
}
for (const [file, expected] of Object.entries(manifest.sources)) {
  assert.equal(hash(readFileSync(file)), expected, `Product source changed after build: ${file}`)
}
const walk = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(path.join(directory, entry.name))
      : [path.join(directory, entry.name)]
  )
const renderer = path.join(app, 'Contents/Resources/app.asar.unpacked/out/renderer')
assert.equal(
  walk(renderer).length,
  Object.keys(manifest.files).filter((file) => file.startsWith('out/renderer/')).length
)
console.log(
  JSON.stringify({ counts, manifest: 'build-manifest.json', productSourcesUnchanged: true })
)
