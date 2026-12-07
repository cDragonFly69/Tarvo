import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve, relative } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { verifyPreloadSource } from '../../../../config/scripts/desktop-build/output-contracts/preload-output-contract.mjs'
import { readRendererBootGraph } from '../../../../config/scripts/desktop-build/output-contracts/renderer-boot-graph.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const output = join(root, '.dravion/performance-optimization/desktop-build')
mkdirSync(output, { recursive: true })
const config = join(output, 'electron.vite.config.ts')
writeFileSync(
  config,
  `
import { electronViteConfig } from '${relative(output, root)}/electron.vite.config'
const targets = ['main', 'preload', 'renderer'] as const
export default Object.fromEntries(targets.map(target => [target, {
  ...electronViteConfig[target],
  build: { ...electronViteConfig[target]!.build, outDir: ${JSON.stringify(output)} + '/' + target }
}]))
`
)
const paths = process.argv.slice(2)
const hashes = Object.fromEntries(
  paths.map((path) => [
    path,
    createHash('sha256')
      .update(readFileSync(join(root, path)))
      .digest('hex')
  ])
)
const started = performance.now()
const require = createRequire(import.meta.url)
const cli = join(dirname(require.resolve('electron-vite/package.json')), 'bin/electron-vite.js')
const result = spawnSync(process.execPath, [cli, 'build', '--config', config], {
  cwd: root,
  env: { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' },
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  timeout: 600_000
})
writeFileSync(
  join(import.meta.dirname, 'production-build.txt'),
  `${result.stdout ?? ''}${result.stderr ?? ''}`
)
const changed = paths.filter(
  (path) =>
    createHash('sha256')
      .update(readFileSync(join(root, path)))
      .digest('hex') !== hashes[path]
)
let verification
if (result.status === 0) {
  verification = {
    preload: await verifyPreloadSource(readFileSync(join(output, 'preload/index.js'), 'utf8')),
    renderer: readRendererBootGraph(join(output, 'renderer'))
  }
}
writeFileSync(
  join(import.meta.dirname, 'production-build.json'),
  JSON.stringify(
    {
      exitCode: result.status,
      signal: result.signal,
      error: result.error?.message,
      elapsedMs: performance.now() - started,
      output,
      sourceHashes: hashes,
      changedDuringBuild: changed,
      verification,
      methodology:
        'Existing production electron-vite config with isolated output directories. No packaging, signing, installation or application launch.'
    },
    null,
    2
  )
)
console.log(
  JSON.stringify({
    exitCode: result.status,
    changedDuringBuild: changed,
    preloadVerified: Boolean(verification?.preload),
    rendererBootBytes: verification?.renderer.totalBytes,
    error: result.error?.message
  })
)
process.exitCode = result.status === 0 && changed.length === 0 ? 0 : 1
