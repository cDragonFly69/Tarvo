import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { tavrodRustRuntimeFilename } from '../../../../src/shared/remote-runtime/tavrod-distribution/tavrod-artifacts.ts'

export function smokeTavrodRustRuntime(directory, target) {
  const program = join(directory, ...tavrodRustRuntimeFilename(target).split('/'))
  const input = JSON.stringify({
    rootPath: directory,
    query: 'rust-smoke',
    limit: 5,
    source: { kind: 'stdin' }
  })
  const expectedPath = 'docs/Tavrod-Rust-Smoke-跨平台.md'
  const result = runProcessSync({
    program,
    args: ['workspace-search-paths'],
    input: `${input}\nREADME.md\0${expectedPath}\0`,
    timeoutMs: 10_000
  })
  if (result.code !== 0) {
    throw new Error(
      `[${target}] bundled workspace-search-paths failed (exit ${result.code}): ${result.stderr}`
    )
  }
  const response = JSON.parse(result.stdout)
  if (
    response.status !== 'ok' ||
    response.paths?.length !== 1 ||
    response.paths[0] !== expectedPath
  ) {
    throw new Error(
      `[${target}] unexpected bundled workspace-search-paths response: ${result.stdout}`
    )
  }
  console.log(`[${target}] bundled tavro-rust verified workspace-search-paths`)
}
