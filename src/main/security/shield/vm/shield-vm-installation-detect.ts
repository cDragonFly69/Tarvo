import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

export type VmInstallationInfo = {
  installedAppName?: 'OrbStack' | 'Docker'
  installedAppPath?: string
  orbCliPath?: string
  dockerCliPath?: string
  hasOrbStackSocket: boolean
  hasDockerSocket: boolean
  hasOrbStack: boolean
  hasDocker: boolean
}

async function pathExists(
  targetPath: string,
  checkAccess: (path: string) => Promise<void>
): Promise<boolean> {
  return checkAccess(targetPath).then(
    () => true,
    () => false
  )
}

async function resolveFirstExistingPath(
  candidates: readonly string[],
  checkAccess: (path: string) => Promise<void>
): Promise<string | undefined> {
  for (const candidate of candidates) {
    if (await pathExists(candidate, checkAccess)) {
      return candidate
    }
  }
  return undefined
}

function buildBinaryCandidates(names: readonly string[], envPath?: string): string[] {
  const dirs = (envPath ?? '')
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean)
  const out: string[] = []
  for (const dir of dirs) {
    for (const name of names) {
      out.push(join(dir, name))
    }
  }
  return out
}

export async function detectVmInstallation(
  platform = process.platform,
  checkAccess: (path: string) => Promise<void> = (p) => access(p),
  envPath: string | undefined = process.env.PATH
): Promise<VmInstallationInfo> {
  if (platform !== 'darwin') {
    return {
      hasOrbStackSocket: false,
      hasDockerSocket: false,
      hasOrbStack: false,
      hasDocker: false
    }
  }
  const home = homedir()
  const userAppsDir = join(home, 'Applications')

  const orbAppCandidates = ['/Applications/OrbStack.app', join(userAppsDir, 'OrbStack.app')]
  const dockerAppCandidates = ['/Applications/Docker.app', join(userAppsDir, 'Docker.app')]

  const orbCliCandidates = Array.from(
    new Set([
      '/usr/local/bin/orbctl',
      '/usr/local/bin/orb',
      '/opt/homebrew/bin/orbctl',
      '/opt/homebrew/bin/orb',
      join(home, '.orbstack/bin/orbctl'),
      join(home, '.orbstack/bin/orb'),
      ...buildBinaryCandidates(['orbctl', 'orb'], envPath)
    ])
  )
  const dockerCliCandidates = Array.from(
    new Set([
      '/usr/local/bin/docker',
      '/opt/homebrew/bin/docker',
      '/Applications/Docker.app/Contents/Resources/bin/docker',
      join(home, '.orbstack/bin/docker'),
      join(home, '.docker/bin/docker'),
      ...buildBinaryCandidates(['docker'], envPath)
    ])
  )

  const orbSocketPath = join(home, '.orbstack/run/docker.sock')
  const dockerSocketCandidates = ['/var/run/docker.sock', join(home, '.docker/run/docker.sock')]

  const [
    orbAppPath,
    dockerAppPath,
    orbCliPath,
    dockerCliPath,
    hasOrbStackSocket,
    dockerSocketPath
  ] = await Promise.all([
    resolveFirstExistingPath(orbAppCandidates, checkAccess),
    resolveFirstExistingPath(dockerAppCandidates, checkAccess),
    resolveFirstExistingPath(orbCliCandidates, checkAccess),
    resolveFirstExistingPath(dockerCliCandidates, checkAccess),
    pathExists(orbSocketPath, checkAccess),
    resolveFirstExistingPath(dockerSocketCandidates, checkAccess)
  ])

  const hasOrbStack = Boolean(orbAppPath || orbCliPath || hasOrbStackSocket)
  const hasDockerSocket = Boolean(dockerSocketPath)
  const hasDocker = Boolean(dockerAppPath || dockerCliPath || hasDockerSocket)
  const installedAppName = hasOrbStack ? 'OrbStack' : hasDocker ? 'Docker' : undefined
  const installedAppPath = hasOrbStack ? orbAppPath : hasDocker ? dockerAppPath : undefined

  return {
    ...(installedAppName ? { installedAppName } : {}),
    ...(installedAppPath ? { installedAppPath } : {}),
    ...(orbCliPath ? { orbCliPath } : {}),
    ...(dockerCliPath ? { dockerCliPath } : {}),
    hasOrbStackSocket,
    hasDockerSocket,
    hasOrbStack,
    hasDocker
  }
}

export async function detectInstalledVmAppName(
  platform = process.platform,
  checkAccess: (path: string) => Promise<void> = (p) => access(p),
  envPath: string | undefined = process.env.PATH
): Promise<'OrbStack' | 'Docker' | undefined> {
  const info = await detectVmInstallation(platform, checkAccess, envPath)
  return info.installedAppName
}
