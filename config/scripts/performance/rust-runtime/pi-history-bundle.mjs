import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { build } from 'esbuild'

export const root = resolve(import.meta.dirname, '../../../..')
export const evidence = join(root, 'docs/reports/assets/2026-12-08-rust-pi-history')
export const digest = (value) => createHash('sha256').update(value).digest('hex')
const collector =
  'src/main/native-chat/agent-session-journal/history-import/journal-pi-active-branch.ts'

export async function bundlePiHistory(outfile, baseline, stream = false, framerSource) {
  const hashes = {}
  await build({
    entryPoints: [join(root, collector)],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent',
    external: ['electron'],
    plugins: [
      {
        name: 'pi-history-baseline',
        setup(builder) {
          builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, ({ path }) => {
            const name = relative(root, path)
            const frozen =
              name === collector ||
              name === 'src/main/native-chat/transcript-streaming/transcript-stream-lines.ts'
            let contents = readFileSync(
              framerSource && name.endsWith('/transcript-stream-lines.ts')
                ? framerSource
                : baseline && frozen
                  ? join(evidence, `baseline-sources/${name.split('/').at(-1)}.txt`)
                  : path,
              'utf8'
            )
            hashes[name] = digest(contents)
            if (stream && name === collector) {
              contents +=
                '\nexport { decodeTranscriptStream } from "../../transcript-streaming/transcript-stream-lines"\n'
            }
            return {
              contents,
              loader: path.endsWith('.ts') ? 'ts' : 'js',
              resolveDir: dirname(path)
            }
          })
        }
      }
    ]
  })
  return hashes
}
