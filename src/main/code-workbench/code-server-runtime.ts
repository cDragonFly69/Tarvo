import { createHash } from 'node:crypto'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { join } from 'node:path'
import runtimePin from '../../../config/code-server-runtime.json'
import productIdentity from '../../shared/product/product-identity.json'
import { buildPluginWorkerEnv } from '../plugins/workers/parent-process/plugin-worker-env'
import { isCodeServerRecord } from './code-server-validation'

export const CODE_SERVER_VERSION = runtimePin.version

export type CodeRuntimePaths = {
  supervisorEntry: string
  runtimeDirectory: string
  extensionDirectory: string
  profileDirectory: string
}

export type PreparedCodeRuntime = {
  supervisorEntry: string
  program: string
  entry: string
  userDataDirectory: string
  extensionsDirectory: string
  configPath: string
}

export function codeServerEnvironment(
  base: NodeJS.ProcessEnv,
  password: string,
  bridgeUrl: string,
  sessionId: string,
  root: string
): NodeJS.ProcessEnv {
  // Reuse the existing child allowlist; shell startup hooks and inherited server endpoints never cross it.
  const env = buildPluginWorkerEnv(base)
  delete env.ELECTRON_RUN_AS_NODE
  delete env.TAVRO_USER_DATA_PATH
  delete env.GIT_TERMINAL_PROMPT
  return {
    ...env,
    PASSWORD: password,
    DRAVION_CODE_BRIDGE_URL: bridgeUrl,
    DRAVION_CODE_SESSION_ID: sessionId,
    DRAVION_CODE_ROOT: root
  }
}

const verifiedRuntimePaths = new Map<string, { program: string; entry: string }>()

export async function prepareCodeRuntime(
  paths: CodeRuntimePaths,
  root: string,
  dark: boolean
): Promise<PreparedCodeRuntime> {
  const cacheKey = `${paths.runtimeDirectory}\0${paths.supervisorEntry}`
  let verified = verifiedRuntimePaths.get(cacheKey)
  if (!verified) {
    const [rawPackage, rawMetadata] = await Promise.all([
      readFile(join(paths.runtimeDirectory, 'package.json'), 'utf8'),
      readFile(join(paths.runtimeDirectory, 'runtime.json'), 'utf8')
    ])
    const runtimePackage: unknown = JSON.parse(rawPackage)
    if (
      !isCodeServerRecord(runtimePackage) ||
      runtimePackage.name !== 'code-server' ||
      runtimePackage.version !== CODE_SERVER_VERSION
    ) {
      throw new Error(`Code runtime ${CODE_SERVER_VERSION} is missing or has the wrong version.`)
    }
    const metadata: unknown = JSON.parse(rawMetadata)
    if (
      !isCodeServerRecord(metadata) ||
      metadata.name !== 'code-server' ||
      metadata.version !== CODE_SERVER_VERSION ||
      metadata.codeVersion !== runtimePin.codeVersion ||
      metadata.target !== `${process.platform}-${process.arch}`
    ) {
      throw new Error('The Code runtime does not match this application and computer.')
    }
    const program = join(
      paths.runtimeDirectory,
      'lib',
      process.platform === 'win32' ? 'node.exe' : 'node'
    )
    const entry = join(paths.runtimeDirectory, 'out', 'node', 'entry.js')
    await Promise.all([
      access(program, constants.X_OK),
      access(entry),
      access(paths.supervisorEntry)
    ])
    verified = { program, entry }
    verifiedRuntimePaths.set(cacheKey, verified)
  }
  const { program, entry } = verified
  const key = createHash('sha256').update(`local\0${root}`).digest('hex')
  const directory = join(paths.profileDirectory, 'code-workbench', key)
  const userDataDirectory = join(directory, 'user-data')
  const extensionsDirectory = join(directory, 'extensions')
  await Promise.all([
    mkdir(join(userDataDirectory, 'User'), { recursive: true, mode: 0o700 }),
    mkdir(extensionsDirectory, { recursive: true, mode: 0o700 })
  ])
  const configPath = join(directory, 'config.yaml')
  // Always name a private config; code-server must never create/read the user's default config or password.
  await writeFile(configPath, '{}\n', { mode: 0o600 })
  try {
    await writeFile(
      join(userDataDirectory, 'User', 'settings.json'),
      JSON.stringify(
        {
          'workbench.colorTheme': dark ? 'Default Dark Modern' : 'Default Light Modern',
          'telemetry.telemetryLevel': 'off',
          'update.mode': 'none',
          'workbench.startupEditor': 'none',
          'workbench.secondarySideBar.defaultVisibility': 'hidden',
          'window.title': `\${dirty}\${activeEditorShort}\${separator}\${rootName}\${separator}${productIdentity.name} Code`,
          'terminal.integrated.enablePersistentSessions': false
        },
        null,
        2
      ),
      { flag: 'wx', mode: 0o600 }
    )
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')) {
      throw error
    }
  }
  return {
    program,
    entry,
    supervisorEntry: paths.supervisorEntry,
    userDataDirectory,
    extensionsDirectory,
    configPath
  }
}

export function codeServerArguments(
  runtime: PreparedCodeRuntime,
  root: string,
  sessionId: string,
  socketPath: string,
  port = 0
): string[] {
  return [
    runtime.entry,
    '--app-name',
    `${productIdentity.name} Code`,
    '--config',
    runtime.configPath,
    '--bind-addr',
    `127.0.0.1:${port}`,
    '--auth',
    'password',
    '--cookie-suffix',
    sessionId,
    '--session-socket',
    socketPath,
    '--user-data-dir',
    runtime.userDataDirectory,
    '--extensions-dir',
    runtime.extensionsDirectory,
    '--disable-telemetry',
    '--disable-update-check',
    root
  ]
}
