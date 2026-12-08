import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildTasks, buildWorkspacePackages } from './check-changed.mjs'

let root

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'tavro-changed-plan-')))
  writeFileSync(join(root, 'package.json'), '{"private":true}')
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

function writeFixture(file, source = '') {
  const target = join(root, file)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, source)
  return target
}

it('keeps every explicit test exactly once in bounded official test invocations', () => {
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'junction')
  const tests = Array.from(
    { length: 113 },
    (_, index) => `src/feature-${String(index).padStart(3, '0')}.test.ts`
  )
  for (const file of tests) {
    writeFixture(file)
  }
  const tasks = buildTasks(
    root,
    {
      typecheckProjects: [],
      unitTests: { related: tests, colocated: [tests[0], tests.at(-1)] },
      staticAnalysis: false,
      checks: []
    },
    { files: tests, mergeBase: 'HEAD', maxWorkers: '2', bun: () => 'bun', transitive: false }
  )
  expect(tasks).toHaveLength(1)
  const [nativeRuntime, ...batches] = tasks[0].steps
  expect(nativeRuntime.args).toEqual([
    'config/scripts/native-build/node-addons/ensure-native-runtime.mjs',
    '--runtime=node'
  ])
  const selections = batches.map(({ program, args }) => {
    expect(program).toBe(process.execPath)
    expect(args.slice(0, 2)).toEqual([
      'config/scripts/test-runtime/execution-policy/run-vitest.mjs',
      'run'
    ])
    const configAt = args.indexOf('--config')
    expect(args.slice(configAt)).toEqual([
      '--config',
      'config/vitest.config.ts',
      '--passWithNoTests',
      '--maxWorkers=2'
    ])
    return args.slice(2, configAt)
  })
  expect(selections.map((batch) => batch.length)).toEqual([20, 20, 20, 20, 20, 13])
  expect(selections.flat()).toEqual(tests)
})

it('keeps long static-analysis selections bounded without widening their scope', () => {
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'junction')
  const files = Array.from(
    { length: 200 },
    (_, index) => `src/${'long-path-'.repeat(15)}${index}.ts`
  )
  for (const file of files) {
    writeFixture(file)
  }
  const tasks = buildTasks(
    root,
    {
      typecheckProjects: [],
      unitTests: { related: [], colocated: [] },
      staticAnalysis: true,
      checks: []
    },
    { files, mergeBase: 'HEAD', maxWorkers: '2', bun: () => 'bun', transitive: false }
  )
  const format = tasks.find(({ name }) => name === 'format')
  const lint = tasks.find(({ name }) => name === 'oxlint')
  for (const steps of [
    format.steps,
    lint.steps.filter(({ args }) => args.includes('--quiet')),
    lint.steps.filter(({ args }) => args.includes('--deny-warnings'))
  ]) {
    expect(steps.length).toBeGreaterThan(1)
    const selections = steps.map(({ args }) => {
      expect(args).not.toContain('.')
      expect(args).not.toContain('src/')
      const selected = args.filter((argument) => files.includes(argument))
      expect(selected.length).toBeGreaterThan(0)
      expect(selected.join(' ').length).toBeLessThanOrEqual(24_000)
      return selected
    })
    expect(selections.flat()).toEqual(files)
  }
})

it('builds packages with the current runtime and the upstream script without a package-manager run', () => {
  const marker = join(root, 'build-result.json')
  writeFixture(
    'config/scripts/workspace-package-build/build-workspace-packages.mjs',
    `import { writeFileSync } from 'node:fs'
writeFileSync(process.env.TAVRO_BUILD_MARKER, JSON.stringify({ executable: process.execPath, cwd: process.cwd() }))
`
  )
  buildWorkspacePackages(root, { ...process.env, TAVRO_BUILD_MARKER: marker })
  expect(JSON.parse(readFileSync(marker, 'utf8'))).toEqual({
    executable: process.execPath,
    cwd: root
  })
})

it('reports a failed workspace build instead of continuing with stale outputs', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  writeFixture(
    'config/scripts/workspace-package-build/build-workspace-packages.mjs',
    "process.stderr.write('workspace build refused\\n'); process.exitCode = 7\n"
  )
  expect(() => buildWorkspacePackages(root, process.env)).toThrow('Workspace package build failed.')
  expect(error).toHaveBeenCalledWith('workspace build refused')
})
