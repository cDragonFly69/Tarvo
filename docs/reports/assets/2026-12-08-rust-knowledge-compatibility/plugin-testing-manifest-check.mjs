import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const repository = process.cwd()
const modulePath = resolve(process.argv[2] ?? 'resources/plugins/declarative/tavro-testing.mjs')
const { mockHost } = await import(pathToFileURL(modulePath).href)
const root = await mkdtemp(join(tmpdir(), 'tavro-testing-manifest-'))
const currentName = 'tavro-plugin.json'
const legacyName = 'orca-plugin.json'
const parent = '{"capabilities":[{"kind":"parent-only"}]}'
const content = '{"capabilities":[{"kind":"fixture-capability"}]}'
const checks = []

async function fixture(name, files) {
  const directory = join(root, name)
  await mkdir(directory)
  for (const [filename, bytes] of Object.entries(files)) {
    await writeFile(join(directory, filename), bytes)
  }
  process.chdir(directory)
  return directory
}

try {
  await writeFile(join(root, currentName), parent)
  for (const [name, files] of [
    ['current', { [currentName]: content }],
    ['legacy', { [legacyName]: content }],
    ['equal', { [currentName]: content, [legacyName]: content }]
  ]) {
    await fixture(name, files)
    assert.deepEqual(mockHost().capabilities, ['fixture-capability'])
    checks.push(name)
  }
  await fixture('missing', {})
  assert.deepEqual(mockHost().capabilities, ['parent-only'])
  checks.push('missing child inherits nearest parent')

  await fixture('conflict', { [currentName]: content, [legacyName]: parent })
  assert.throws(() => mockHost(), /different contents/)
  checks.push('conflict refuses parent fallback')

  await fixture('malformed', { [currentName]: '{' })
  assert.throws(() => mockHost(), SyntaxError)
  checks.push('malformed JSON refuses parent fallback')

  await fixture('array', { [currentName]: '[]' })
  assert.throws(() => mockHost(), /must be an object/)
  checks.push('nonobject manifest rejected')

  const directory = await fixture('directory', { [legacyName]: content })
  await mkdir(join(directory, currentName))
  assert.throws(
    () => mockHost(),
    (error) => error instanceof Error && 'code' in error
  )
  checks.push('file I/O failure refuses legacy and parent fallback')
  console.log(
    JSON.stringify(
      { platform: process.platform, modulePath, checks, passed: checks.length },
      null,
      2
    )
  )
} finally {
  process.chdir(repository)
  await rm(root, { recursive: true, force: true })
}
