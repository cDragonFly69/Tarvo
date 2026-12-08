import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { OXLINT_SCANS } from '../../../../config/scripts/preflight/changed-checks/check-changed-code-quality.mjs'
import { secondaryGeneratedBundleIgnoreArgs } from '../../../../config/scripts/preflight/changed-checks/secondary-scan-directive-pattern.mjs'
import { resolveOxlintInvocation } from '../../../../config/scripts/tool-invocation/oxlint-cli-invocation.mjs'

const repository = process.cwd()
const root = await mkdtemp(join(tmpdir(), 'tavro-secondary-scope-'))
const rule = 'resources/plugins/declarative/*.mjs'
const { command, prefixArgs } = resolveOxlintInvocation(repository)
const config = 'config/oxlint-code-quality-type-aware.json'
const generated = 'resources/plugins/declarative/probe.mjs'
const handwritten = 'src/handwritten.mjs'
const source = `export function classify(value) {
  switch (typeof value) { case 'number': return 'number' }
  return 'other'
}
`
const records = []

function run(args, files, cwd) {
  const result = spawnSync(command, [...prefixArgs, ...args, '--format', 'json', ...files], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024
  })
  if (result.error) {
    throw result.error
  }
  return { exitCode: result.status, ...JSON.parse(result.stdout) }
}

try {
  await symlink(join(repository, 'node_modules'), join(root, 'node_modules'), 'junction')
  for (const file of [generated, handwritten]) {
    await mkdir(join(root, file, '..'), { recursive: true })
    await writeFile(join(root, file), source)
  }
  await mkdir(join(root, 'config'))
  await writeFile(join(root, config), await readFile(config))
  await writeFile(join(root, '.oxlintrc.json'), JSON.stringify({ ignorePatterns: [rule] }))
  assert.deepEqual(secondaryGeneratedBundleIgnoreArgs(repository), ['--ignore-pattern', rule])
  assert.deepEqual(secondaryGeneratedBundleIgnoreArgs(root), ['--ignore-pattern', rule])
  for (const [phase, extra] of [
    ['before', []],
    ['after', secondaryGeneratedBundleIgnoreArgs(root)]
  ]) {
    const output = run(
      ['--type-aware', '--config', config, ...extra],
      [generated, handwritten],
      root
    )
    assert.equal(output.exitCode, 1)
    assert.deepEqual(
      output.diagnostics.map((item) => item.filename).sort(),
      phase === 'before' ? [generated, handwritten].sort() : [handwritten]
    )
    assert.ok(
      output.diagnostics.every((item) => item.code === 'typescript(switch-exhaustiveness-check)')
    )
    records.push({ phase, ...output })
  }
  await writeFile(join(root, '.oxlintrc.json'), JSON.stringify({ ignorePatterns: [] }))
  assert.deepEqual(secondaryGeneratedBundleIgnoreArgs(root), [])
  const files = [
    'resources/plugins/declarative/tavro-testing.mjs',
    'src/shared/plugins/declarative/testing/tavro-testing.ts',
    'src/main/runtime/rpc/server/runtime-metadata.ts',
    'src/main/persistence/profile-state/legacy-json/profile-state-migration-publication.test.ts',
    'config/scripts/preflight/changed-checks/check-changed-code-quality.mjs',
    'config/scripts/preflight/changed-checks/secondary-scan-directive-pattern.mjs',
    'docs/reports/assets/2026-12-08-rust-knowledge-compatibility/profile-discovery-audit.mjs',
    'docs/reports/assets/2026-12-08-rust-knowledge-compatibility/secondary-generated-scope-check.mjs'
  ]
  for (const scan of OXLINT_SCANS.filter(
    (item) => item.label === 'type-aware code quality' || item.label === 'casting code quality'
  )) {
    const result = run(
      [...scan.args, ...secondaryGeneratedBundleIgnoreArgs(repository)],
      files,
      repository
    )
    assert.equal(result.exitCode, 0, JSON.stringify(result))
    assert.deepEqual(result.diagnostics, [])
    records.push({ phase: `targeted ${scan.label}`, ...result })
  }
  console.log(
    JSON.stringify(
      {
        rootRule: rule,
        handwrittenFailureStillDetected: true,
        removingRootExclusionRemovesSecondaryExclusion: true,
        records
      },
      null,
      2
    )
  )
} finally {
  await rm(root, { recursive: true, force: true })
}
