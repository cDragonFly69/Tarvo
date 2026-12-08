import { readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { build } from 'esbuild'
import { root, digest } from './claude-record-bundle.mjs'

export { root, digest }
export const evidence = join(root, 'docs/reports/assets/2026-12-08-claude-rust-projection')

export async function bundleClaude(path, baseline) {
  const saved = JSON.parse(readFileSync(join(evidence, 'baseline.json'), 'utf8')).sourceHashes
  const hashes = {}
  await build({
    stdin: {
      contents:
        "export * from './transcript-record-parser'; export * from './transcript-usage-projection'; export * from './worktree-attribution'",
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
        name: 'frozen-claude-projection',
        setup(builder) {
          builder.onResolve({ filter: /^\./ }, (args) => {
            if (!baseline) {
              return
            }
            const path = resolve(args.resolveDir, `${args.path}.ts`)
            if (saved[relative(root, path)]) {
              return { path }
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

export function projectionCore(result) {
  const state = result.parseResumeState
  return {
    sessions: result.sessions,
    dailyAggregates: result.dailyAggregates,
    ownedDedupeKeys: result.ownedDedupeKeys,
    hasDeferredClaims: result.hasDeferredClaims,
    projectionVersion: result.projectionVersion,
    checkpoint: state && {
      ownedTokenMaxima: state.ownedTokenMaxima,
      projections: state.projections,
      encounterOrder: state.encounterOrder
    }
  }
}
