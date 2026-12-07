import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../../', import.meta.url))
const runtime = resolve(
  process.argv[2] ?? '/Applications/Tavro.app/Contents/Resources/code-server-runtime'
)
const output = resolve(process.argv[3] ?? join(import.meta.dirname, 'runtime-audit.json'))
const read = (path) => readFile(path, 'utf8')
const pin = JSON.parse(await read(join(root, 'config/code-server-runtime.json')))
const metadata = JSON.parse(await read(join(runtime, 'runtime.json')))
assert.equal(metadata.version, pin.version)
assert.equal(metadata.codeVersion, pin.codeVersion)
const workbenchPath = 'lib/vscode/out/vs/code/browser/workbench/workbench.js'
const workbench = await read(join(runtime, workbenchPath))
const extension = await read(join(root, 'resources/code-workbench-extension/extension.cjs'))
const bridge = await read(join(root, 'src/main/code-workbench/code-server-extension-bridge.ts'))
const session = await read(join(root, 'src/main/code-workbench/code-server-session.ts'))
const declarations = await read(
  join(root, 'src/code-workbench/node_modules/@codingame/monaco-vscode-api/vscode-dts/vscode.d.ts')
)
const debugDeclaration = declarations.slice(declarations.indexOf('export namespace debug {'))
const report = {
  date: '2026-12-04',
  runtime,
  codeServerVersion: metadata.version,
  codeVersion: metadata.codeVersion,
  workbenchPath,
  workbenchSha256: createHash('sha256').update(workbench).digest('hex'),
  inspection: {
    moduleExports: [...workbench.matchAll(/export\{([^}]+)\};/g)].map((match) => match[1]),
    nativeAwaitedStorageFlushBeforeShutdown:
      /await this\.storageService\.flush\(1\),this\.doShutdown\(\)/.test(workbench),
    nativeAsyncShutdownJoinersUnsupported: workbench.includes(
      'Long running operations during shutdown are unsupported in the web'
    ),
    nativeLifecycleShutdownFacadeExists: /shutdown:\(\)=>\w+\.shutdown\(\)/.test(workbench),
    nativeWorkingCopyDirtyCountExists: workbench.includes('get dirtyCount(){'),
    nativeTaskActivityExists: workbench.includes('async getActiveTasks(){'),
    extensionCurrentDirtyStateOnly:
      extension.includes('...readDirtyState()') && !extension.includes('taskExecutions'),
    bridgeHasSuspendOrShutdownCommand: /\b(suspend|shutdown|hibernate)\b/.test(bridge),
    managedCloseAbortsProcessBeforeRelease: session.includes('this.controller.abort()'),
    stableDebugApiHasActiveSession: /export let activeDebugSession: DebugSession \| undefined/.test(
      debugDeclaration
    ),
    stableDebugApiHasSessionEnumeration:
      /export (?:let|const|function) (?:debugSessions|sessions|getDebugSessions)\b/.test(
        debugDeclaration
      )
  },
  automaticSuspendEnabled: false,
  findings: [
    'The fixed runtime contains native lifecycle and activity services, but its exported browser module does not expose the workbench lifecycle facade to the owning Tavro iframe bridge.',
    'Native shutdown waits for a storage flush; iframe removal and process termination do not provide that acknowledged persistence boundary.',
    'Stable extension debug API exposes the selected debug session and events, not a complete initial session inventory. Counting later events cannot prove no pre-existing debugger.',
    'A future native integration must account for activity starting while async storage flush is in progress and asynchronous extension shutdown work. The existing close path is not sufficient proof for unattended suspension.',
    'Build integration was located in config/build-plugins/code-workbench-assets.ts and config/electron-builder.config.cjs. No minified runtime patch or automatic termination was enabled in this change.'
  ],
  upstreamPrimarySources: [
    'https://github.com/microsoft/vscode/blob/main/src/vs/workbench/browser/web.api.ts',
    'https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/lifecycle/browser/lifecycleService.ts',
    'https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/host/browser/browserHostService.ts',
    'https://github.com/microsoft/vscode/blob/main/src/vs/workbench/api/common/extHostDebugService.ts'
  ],
  memorySavingsMeasured: false,
  limitation:
    'Static inspection of the exact installed runtime, plus upstream source review. Does not prove runtime restoration or memory savings.'
}
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`)
console.log(JSON.stringify(report, null, 2))
