import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { build } from 'esbuild'

export const root = resolve(import.meta.dirname, '../../../..')
export const evidence = join(root, 'docs/reports/assets/2026-12-08-claude-rust-parser')
export const digest = (value) => createHash('sha256').update(value).digest('hex')
const saved = new Set([
  'transcript-record-parser.ts',
  'transcript-usage-projection.ts',
  'transcript-token-checkpoint.ts',
  'usage-aggregation.ts'
])

export async function bundleClaude(path, baseline) {
  const hashes = {}
  await build({
    stdin: {
      contents:
        "export * from './transcript-record-parser'; export * from './transcript-usage-projection'",
      resolveDir: join(root, 'src/main/claude-usage'),
      loader: 'ts'
    },
    outfile: path,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
    external: ['electron'],
    plugins: [
      {
        name: 'saved-claude-records',
        setup(builder) {
          builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, ({ path: file }) => {
            const useSaved =
              baseline &&
              ((dirname(file) === join(root, 'src/main/claude-usage') &&
                saved.has(basename(file))) ||
                file === join(root, 'src/main/usage/source-input/jsonl/jsonl-line-offsets.ts'))
            const contents = readFileSync(
              useSaved ? join(evidence, 'baseline-sources', `${basename(file)}.txt`) : file,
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
