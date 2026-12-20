import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { build } from 'esbuild'

export const root = resolve(import.meta.dirname, '../../../..')
const baselineDir = join(
  root,
  'docs/reports/assets/2026-12-09-antigravity-rust-usage/baseline-sources'
)
const saved = new Set([
  'antigravity-database-reader.ts',
  'antigravity-model-ids.ts',
  'antigravity-model-pricing.ts',
  'antigravity-protobuf-usage.ts',
  'antigravity-usage-cache.ts',
  'antigravity-usage-dedupe.ts',
  'antigravity-usage-reader.ts',
  'antigravity-usage-scanner.ts',
  'antigravity-usage-snapshot.ts',
  'journal-usage-event.ts',
  'journal-usage-scan.ts',
  'store.ts'
])

export const digest = (value) => createHash('sha256').update(value).digest('hex')

export async function bundleAntigravity(outPath, baseline) {
  const hashes = {}
  const agyDir = join(root, 'src/main/antigravity-usage')
  const entry = baseline
    ? `export { AntigravityUsageScanner } from './antigravity-usage-scanner'
export { readAntigravityUsage } from './antigravity-usage-reader'
export { readAntigravityDatabase } from './antigravity-database-reader'
export { makeAntigravityUsageCache } from './antigravity-usage-cache'
export { AntigravityJournalUsageScan } from './journal-usage-scan'
export { buildAntigravityUsageSnapshot } from './antigravity-usage-snapshot'
`
    : `export { AntigravityUsageScanner } from './antigravity-usage-scanner'
export { readAntigravityUsage } from './antigravity-usage-reader'
export { makeAntigravityUsageCache } from './antigravity-usage-cache'
export { AntigravityJournalUsageScan } from './journal-usage-scan'
export { buildAntigravityUsageSnapshot } from './antigravity-usage-snapshot'
`

  await build({
    stdin: {
      contents: entry,
      resolveDir: agyDir,
      sourcefile: 'antigravity-bench-entry.ts',
      loader: 'ts'
    },
    outfile: outPath,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
    external: ['electron', 'better-sqlite3', 'bun:sqlite'],
    plugins: [
      {
        name: 'saved-antigravity-usage',
        setup(builder) {
          if (baseline) {
            builder.onResolve(
              {
                filter:
                  /^\.\/(antigravity-database-reader|antigravity-protobuf-usage|antigravity-usage-dedupe|antigravity-model-ids|antigravity-model-pricing|antigravity-usage-cache|antigravity-usage-reader|antigravity-usage-scanner|antigravity-usage-snapshot|journal-usage-event|journal-usage-scan|store)$/
              },
              ({ path: file, resolveDir }) => ({ path: resolve(resolveDir, `${file}.ts`) })
            )
          }
          builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, ({ path: file }) => {
            const useSaved = baseline && dirname(file) === agyDir && saved.has(basename(file))
            const contents = readFileSync(
              useSaved ? join(baselineDir, `${basename(file)}.txt`) : file,
              'utf8'
            )
            hashes[relative(root, file)] = digest(contents)
            return {
              contents,
              loader: file.endsWith('.ts') ? 'ts' : 'js',
              resolveDir: dirname(file)
            }
          })
        }
      }
    ]
  })
  return hashes
}

export function canonical(value) {
  if (Array.isArray(value)) {
    return value.map(canonical)
  }
  if (value instanceof Map) {
    return canonical(Object.fromEntries([...value.entries()].sort((a, b) => a[0] - b[0])))
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])])
    )
  }
  return value
}
