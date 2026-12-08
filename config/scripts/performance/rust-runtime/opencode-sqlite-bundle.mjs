import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { build } from 'esbuild'

export const root = resolve(import.meta.dirname, '../../../..')
const directory = join(root, 'docs/reports/assets/2026-12-08-opencode-rust-sqlite/baseline-sources')
const saved = new Set([
  'scanner.ts',
  'opencode-usage-row-queries.ts',
  'opencode-usage-row-parsing.ts',
  'opencode-usage-worktree-attribution.ts',
  'schema-helpers.ts'
])
export const digest = (value) => createHash('sha256').update(value).digest('hex')

export async function bundleOpenCode(path, baseline) {
  const hashes = {}
  await build({
    entryPoints: [join(root, 'src/main/opencode-usage/scanner.ts')],
    outfile: path,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
    external: ['electron', 'better-sqlite3', 'bun:sqlite'],
    plugins: [
      {
        name: 'saved-opencode-sqlite',
        setup(builder) {
          builder.onResolve(
            {
              filter: /opencode-usage-row-(queries|parsing)$|opencode-usage-worktree-attribution$/
            },
            ({ path: file, resolveDir }) => ({ path: resolve(resolveDir, `${file}.ts`) })
          )
          builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, ({ path: file }) => {
            const useSaved =
              baseline &&
              dirname(file) === join(root, 'src/main/opencode-usage') &&
              saved.has(basename(file))
            const contents = readFileSync(
              useSaved ? join(directory, `${basename(file)}.txt`) : file,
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
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])])
    )
  }
  return value
}
