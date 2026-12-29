import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import {
  rustRuntimeFingerprint,
  rustRuntimeOutputPath
} from '../../native-build/build-rust-runtime.mjs'

export async function captureKnowledgeInputs(root, executable, bridgeInputs) {
  const target = `${process.platform}-${process.arch}`
  const sourceFingerprint = rustRuntimeFingerprint(root, target)
  const standardRuntime = executable === rustRuntimeOutputPath(root, target)
  const buildStamp = standardRuntime
    ? (await readFile(`${executable}.sha256`, 'utf8')).trim()
    : null
  if (standardRuntime) {
    assert.equal(buildStamp, sourceFingerprint, 'standard runtime is stale; run build:rust-runtime')
  }
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '-z',
      '--',
      'native/tavro-rust',
      'src/main/tavro-tools/knowledge',
      'config/scripts/runtime-verification/rust-knowledge',
      'config/scripts/native-build/build-rust-runtime.mjs'
    ],
    { cwd: root, encoding: 'utf8' }
  )
    .split('\0')
    .filter((file) => /(?:\.(?:rs|ts|mjs)|Cargo\.(?:toml|lock))$/.test(file))
  const inputs = [...new Set([...files, ...bridgeInputs])].sort()
  const hashes = await Promise.all(
    inputs.map(async (file) => [
      relative(root, resolve(root, file)),
      createHash('sha256')
        .update(await readFile(resolve(root, file)))
        .digest('hex')
    ])
  )
  return {
    head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
    target,
    sourceHashes: Object.fromEntries(hashes),
    runtime: {
      path: relative(root, executable),
      sha256: createHash('sha256')
        .update(await readFile(executable))
        .digest('hex'),
      standardRuntime,
      sourceFingerprint,
      buildStamp
    }
  }
}

export function observeLegacyCard(parse, text) {
  try {
    return { accepted: true, card: parse(text), error: null }
  } catch (error) {
    return { accepted: false, card: null, error: error.message }
  }
}

export function summarizeCompatibility(checks, yamlFixtures) {
  const paths = checks.filter(
    (check) => check.operation === 'legacy path and rollback compatibility'
  )
  const yamlCompared = yamlFixtures.filter((fixture) => !fixture.explicitSafeReject)
  return {
    records: checks.length,
    paths: {
      records: paths.length,
      equivalent: paths.filter((check) => check.comparison === 'legacy-equivalence').length,
      intentionalRejections: paths.filter((check) => check.comparison === 'intentional-rejection')
        .length
    },
    yaml: {
      compared: yamlCompared.length,
      accepted: yamlCompared.filter((fixture) => fixture.accepted).length,
      bidirectionalWrites: yamlCompared.filter(
        (fixture) => fixture.roundTrip !== null && !fixture.mismatch
      ).length,
      matchedRejections: yamlCompared.filter((fixture) => !fixture.accepted && !fixture.mismatch)
        .length,
      intentionalRejections: yamlFixtures.filter((fixture) => fixture.explicitSafeReject).length
    },
    unicodeHostRejections: checks.filter(
      (check) => check.operation === 'RPC lone UTF-16 surrogate rejected without crash'
    ).length
  }
}
