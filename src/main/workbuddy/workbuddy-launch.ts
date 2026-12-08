// SPDX-License-Identifier: LGPL-3.0-only
// Adapted from BytePioneer-AI/codex-host, preserved in Dravion c276d0b22a8afa28490083d9a300300216298abc.
// Modified for Dravion: native product metadata selects the account root and ACP launch.
import { constants } from 'node:fs'
import { access, readFile, stat } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import { WORKBUDDY_CREDENTIAL_PRELOAD } from './workbuddy-credential-bootstrap'

export type WorkBuddyInstallation = {
  executable: string
  cli: string
  configFolder: '.workbuddy' | '.workbuddy-ai'
  version: string
  liteOnly: boolean
}

type WorkBuddyDiscoveryInput = {
  env: Readonly<NodeJS.ProcessEnv>
  homePath?: string
  platform?: NodeJS.Platform
}

function pathsFor(platform: NodeJS.Platform): typeof posix {
  return platform === 'win32' ? win32 : posix
}

function isMetadataRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function isFile(path: string, executable = false): Promise<boolean> {
  try {
    if (!(await stat(path)).isFile()) {
      return false
    }
    await access(path, executable ? constants.X_OK : constants.R_OK)
    return true
  } catch {
    return false
  }
}

export function workBuddyInstallCandidates({
  env,
  platform = process.platform,
  homePath = env.HOME ?? env.USERPROFILE ?? homedir()
}: WorkBuddyDiscoveryInput): string[] {
  const paths = pathsFor(platform)
  const configured = env.WORKBUDDY_APP_PATH?.trim()
  if (configured) {
    if (!paths.isAbsolute(configured)) {
      throw new Error('WORKBUDDY_APP_PATH must be absolute')
    }
    return [configured]
  }
  if (platform === 'darwin') {
    return ['/Applications', paths.join(homePath, 'Applications')].flatMap((root) =>
      ['WorkBuddy.app', 'WorkBuddy AI.app'].map((name) => paths.join(root, name))
    )
  }
  if (platform === 'linux') {
    return ['/opt/WorkBuddy', '/opt/WorkBuddy AI', '/opt/WorkBuddyAI']
  }
  if (platform === 'win32') {
    const roots = [
      env.LOCALAPPDATA && paths.join(env.LOCALAPPDATA, 'Programs'),
      env.ProgramFiles,
      env['ProgramFiles(x86)']
    ].filter((root): root is string => Boolean(root))
    return roots.flatMap((root) =>
      ['WorkBuddy', 'WorkBuddy AI', 'WorkBuddyAI'].map((name) => paths.join(root, name))
    )
  }
  return []
}

async function inspectInstallation(
  root: string,
  platform: NodeJS.Platform
): Promise<WorkBuddyInstallation | null> {
  const paths = pathsFor(platform)
  const entries =
    platform === 'darwin'
      ? [paths.join('Contents', 'MacOS', 'Electron')]
      : platform === 'win32'
        ? ['WorkBuddy.exe', 'WorkBuddy AI.exe', 'WorkBuddyAI.exe']
        : ['workbuddy']
  let executable: string | undefined
  for (const entry of entries) {
    const candidate = paths.join(root, entry)
    if (await isFile(candidate, platform !== 'win32')) {
      executable = candidate
      break
    }
  }
  if (!executable) {
    return null
  }
  const cliRoot = paths.join(
    root,
    ...(platform === 'darwin' ? ['Contents', 'Resources'] : ['resources']),
    'app.asar.unpacked',
    'cli'
  )
  const cli = paths.join(cliRoot, 'bin', 'codebuddy')
  if (!(await isFile(cli))) {
    throw new Error('WorkBuddy installation is missing its bundled CLI')
  }
  const product: unknown = JSON.parse(await readFile(paths.join(cliRoot, 'product.json'), 'utf8'))
  if (
    !isMetadataRecord(product) ||
    typeof product.productName !== 'string' ||
    !/^WorkBuddy(?: AI)?$/.test(product.productName) ||
    (product.dataFolderName !== '.workbuddy' && product.dataFolderName !== '.workbuddy-ai')
  ) {
    throw new Error('WorkBuddy installation has an unsupported product or account directory')
  }
  const metadata: unknown = JSON.parse(await readFile(paths.join(cliRoot, 'package.json'), 'utf8'))
  if (!isMetadataRecord(metadata)) {
    throw new Error('WorkBuddy bundled CLI version is unavailable')
  }
  const customPackage = isMetadataRecord(metadata.publishConfig)
    ? metadata.publishConfig.customPackage
    : undefined
  const version =
    (isMetadataRecord(customPackage) ? customPackage.version : undefined) ?? metadata.version
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(version)) {
    throw new Error('WorkBuddy bundled CLI version is unavailable')
  }
  const [full, headless, lite] = await Promise.all([
    isFile(paths.join(cliRoot, 'dist', 'codebuddy.js')),
    isFile(paths.join(cliRoot, 'dist', 'codebuddy-headless.js')),
    isFile(paths.join(cliRoot, 'dist', 'codebuddy-lite-wb.mjs'))
  ])
  if (!full && !headless && !lite) {
    throw new Error('WorkBuddy installation has no runnable CLI bundle')
  }
  return {
    executable,
    cli,
    configFolder: product.dataFolderName,
    version,
    liteOnly: lite && !headless && !full
  }
}

export async function findWorkBuddyInstallation(
  input: WorkBuddyDiscoveryInput
): Promise<WorkBuddyInstallation | null> {
  const platform = input.platform ?? process.platform
  for (const root of workBuddyInstallCandidates(input)) {
    const installation = await inspectInstallation(root, platform)
    if (installation) {
      return installation
    }
  }
  return null
}

export async function workBuddyConfigDirectory(
  homePath: string,
  env: NodeJS.ProcessEnv
): Promise<string> {
  const paths = pathsFor(process.platform)
  if (env.WORKBUDDY_CONFIG_DIR?.trim()) {
    return paths.resolve(env.WORKBUDDY_CONFIG_DIR)
  }
  const installation = await findWorkBuddyInstallation({ env, homePath })
  if (!installation) {
    throw new Error('WorkBuddy is not installed; install and sign in to WorkBuddy first')
  }
  return paths.join(homePath, installation.configFolder)
}

export async function resolveWorkBuddyLaunch(input: WorkBuddyDiscoveryInput): Promise<{
  command: string
  prefixArgs: string[]
  env: Record<string, string>
  version: string
}> {
  const platform = input.platform ?? process.platform
  const installation = await findWorkBuddyInstallation(input)
  if (!installation) {
    throw new Error('WorkBuddy is not installed; install and sign in to WorkBuddy first')
  }
  const paths = pathsFor(platform)
  const homePath = input.homePath ?? input.env.HOME ?? input.env.USERPROFILE ?? homedir()
  const configDirectory = input.env.WORKBUDDY_CONFIG_DIR?.trim()
    ? paths.resolve(input.env.WORKBUDDY_CONFIG_DIR)
    : paths.join(homePath, installation.configFolder)
  return {
    command: installation.executable,
    prefixArgs: [
      '--eval',
      `if (!process.argv.includes('--version') && !process.argv.includes('-v')) {\n${WORKBUDDY_CREDENTIAL_PRELOAD}\n}\nrequire(process.argv[1]);`,
      installation.cli
    ],
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      WORKBUDDY_CONFIG_DIR: configDirectory,
      CODEBUDDY_CONFIG_DIR: configDirectory,
      WORKBUDDY_AT_REST_ENCRYPTION: 'fields',
      DISABLE_AUTOUPDATER: '1',
      CODEBUDDY_GATEWAY_AUTH: 'password',
      CODEBUDDY_GATEWAY_PASSWORD: randomBytes(32).toString('base64url'),
      CODEBUDDY_GATEWAY_BASE_PATH: '',
      CODEBUDDY_FORCE_HEADLESS_BUNDLE: '0',
      CODEBUDDY_FORCE_LITE_WB_BUNDLE: installation.liteOnly ? '1' : '0'
    },
    version: installation.version
  }
}
