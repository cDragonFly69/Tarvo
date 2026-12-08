import { readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { build } from 'esbuild'
import { root, digest } from './claude-record-bundle.mjs'

export { root, digest }
export const evidence = join(root, 'docs/reports/assets/2026-12-08-claude-rust-rollups')

export async function bundleClaudeRollups(path, baseline = false) {
  const saved = baseline
    ? JSON.parse(readFileSync(join(evidence, 'baseline.json'), 'utf8')).sourceHashes
    : {}
  const hashes = {}
  await build({
    stdin: {
      contents: [
        'usage-aggregation',
        'claude-usage-report-aggregation',
        'claude-usage-session-rows',
        'persisted-projection-validation'
      ]
        .map((name) => `export * from './${name}';`)
        .join('\n'),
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
        name: 'frozen-claude-rollups',
        setup(builder) {
          builder.onResolve({ filter: /^\./ }, (args) => {
            const file = resolve(args.resolveDir, `${args.path}.ts`)
            if (baseline && saved[relative(root, file)]) {
              return { path: file }
            }
          })
          builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, ({ path: file }) => {
            const key = relative(root, file)
            const contents = readFileSync(
              baseline && saved[key] ? join(evidence, 'baseline-sources', `${key}.txt`) : file,
              'utf8'
            )
            hashes[key] = digest(contents)
            if (baseline && saved[key] && hashes[key] !== saved[key]) {
              throw new Error(`Changed baseline: ${key}`)
            }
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
