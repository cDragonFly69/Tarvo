import { runProcess } from '@tavro/process-host'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { ShieldVmRuntimeStatus as Status } from '../../../../shared/security/shield-types'
import {
  detectInstalledVmAppName,
  detectVmInstallation,
  type VmInstallationInfo
} from './shield-vm-installation-detect'

export { detectInstalledVmAppName, detectVmInstallation, type VmInstallationInfo }

export const image = 'tavro-shield:3.5.0'

export function buildHostEnv(baseEnv: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const home = homedir()
  const preferredPaths = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/Applications/Docker.app/Contents/Resources/bin',
    join(home, '.orbstack/bin'),
    join(home, '.docker/bin')
  ]
  const inheritedPaths = (baseEnv.PATH ?? '')
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean)
  const mergedPath = Array.from(new Set([...preferredPaths, ...inheritedPaths])).join(delimiter)
  return {
    HOME: home,
    // Do not inherit Docker contexts or automatic proxy injection from ~/.docker/config.json.
    DOCKER_CONFIG: '/var/empty',
    PATH: mergedPath
  }
}

export const hostEnv: Record<string, string> = buildHostEnv()
export const dockerHost = (name: string, backend: Status['backend']) => {
  const paths: Record<string, string> = {
    orbstack: '.orbstack/run/docker.sock',
    colima: '.colima/default/docker.sock',
    'desktop-linux': '.docker/run/docker.sock',
    default: '/var/run/docker.sock'
  }
  const path = backend === 'lima-vz' ? `.lima/${name}/sock/docker.sock` : paths[name]
  return `unix://${path.startsWith('/') ? path : join(homedir(), path)}`
}
export async function execute(file: string, args: string[], input?: string): Promise<string> {
  const result = await runProcess({
    program: file,
    args,
    env: buildHostEnv(),
    timeoutMs: input ? 180000 : 2000,
    input,
    killOnOutputLimit: true
  })
  if (result.timedOut) {
    throw new Error('Shield VM command timeout')
  }
  if (result.code !== 0 || result.outputTruncated) {
    throw new Error(`Shield VM ${file} failed (${result.code ?? result.signal})`)
  }
  return result.stdout.trim()
}
const install =
  'brew install lima docker && limactl start --name=tavro --vm-type=vz --mount-only="${SHIELD_WORKSPACE:?}:w,${SHIELD_PROFILE:?}:w" --yes template:docker'

export type ProbeShieldVmRuntimeDeps = {
  checkAccess?: (path: string) => Promise<void>
  envPath?: string
}

function resolveCandidateAppName(
  backend: Status['backend'],
  vmName: string,
  installation: VmInstallationInfo,
  isServing: boolean
): 'OrbStack' | 'Docker' | undefined {
  if (backend === 'orbstack') {
    return 'OrbStack'
  }
  if (backend === 'container') {
    if (vmName === 'colima') {
      return undefined
    }
    if (isServing) {
      return 'Docker'
    }
    return installation.hasDocker ? 'Docker' : installation.installedAppName
  }
  return undefined
}

export async function probeShieldVmRuntime(
  run = execute,
  platform = process.platform,
  arch = process.arch,
  deps: ProbeShieldVmRuntimeDeps = {}
): Promise<Status> {
  const installation = await detectVmInstallation(platform, deps.checkAccess, deps.envPath)
  const installedAppName = installation.installedAppName
  const missing: Status = {
    networkMode: 'transparent-tun',
    available: false,
    backend: 'none',
    version: null,
    vmName: null,
    state: 'missing',
    installHint: platform === 'darwin' ? install : '仅支持 macOS 桌面端',
    ...(installedAppName ? { installedAppName } : {})
  }
  if (platform !== 'darwin') {
    return missing
  }
  const read = async (file: string, ...args: string[]) => run(file, args).catch(() => null)
  const orbProgram = installation.orbCliPath ?? 'orbctl'
  const dockerProgram = installation.dockerCliPath ?? 'docker'
  const [lima, orb, client] = await Promise.all([
    arch === 'arm64' ? read('limactl', 'list', '--json') : null,
    read(orbProgram, 'version').then((v) => v ?? read('orb', '--version')),
    read(dockerProgram, '--version')
  ])
  const candidates: [Status['backend'], string, string | null, string][] = []
  for (const line of lima?.split('\n') ?? []) {
    try {
      const vm = JSON.parse(line)
      if (
        vm?.vmType === 'vz' &&
        typeof vm.name === 'string' &&
        /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,62}$/.test(vm.name)
      ) {
        candidates.push([
          'lima-vz',
          vm.name,
          client,
          `limactl start ${vm.name}（需要 Docker 模板）`
        ])
      }
    } catch {
      continue
    }
  }
  if (orb || installation.hasOrbStack) {
    candidates.push(['orbstack', 'orbstack', orb, '启动 OrbStack'])
  }
  if (client || installation.hasDocker) {
    const dockerNames = client
      ? (['desktop-linux', 'colima', 'default'] as const)
      : (['desktop-linux', 'default'] as const)
    for (const name of dockerNames) {
      candidates.push([
        'container',
        name,
        client,
        name === 'colima' ? '启动 Colima' : '启动 Docker Desktop'
      ])
    }
  }
  const results = await Promise.all(
    candidates.map(async ([backend, vmName, version, hint]): Promise<Status> => {
      const docker = (...args: string[]) =>
        read(dockerProgram, '--host', dockerHost(vmName, backend), ...args)
      const server = client && (await docker('version', '--format', '{{.Server.Version}}'))
      const available = Boolean(
        server && (await docker('image', 'inspect', '--format', '{{.Id}}', image))
      )
      const candidateAppName = resolveCandidateAppName(
        backend,
        vmName,
        installation,
        Boolean(server)
      )
      return {
        networkMode: 'transparent-tun',
        available,
        backend,
        vmName,
        version: server || version,
        state: server ? 'running' : 'stopped',
        ...(candidateAppName ? { installedAppName: candidateAppName } : {}),
        installHint: available
          ? ''
          : server
            ? '点击一键完成隔离配置'
            : client || candidateAppName
              ? hint
              : '请先安装 OrbStack 或 Docker'
      }
    })
  )
  return (
    results.find((r) => r.available) ??
    results.find((r) => r.state === 'running') ??
    results[0] ??
    missing
  )
}

export async function bootstrapShieldVm() {
  const status = await probeShieldVmRuntime()
  if (status.state === 'running' && !status.available && status.vmName) {
    const installation = await detectVmInstallation()
    const dockerProgram = installation.dockerCliPath ?? 'docker'
    await execute(
      dockerProgram,
      ['--host', dockerHost(status.vmName, status.backend), 'build', '-t', image, '-'],
      shieldDockerfile
    )
    return probeShieldVmRuntime()
  }
  return status
}

export const shieldDockerfile = `FROM ghcr.io/sagernet/sing-box:v1.12.12 AS gateway
FROM node:24.14.0-bookworm
COPY --from=gateway /usr/local/bin/sing-box /usr/local/bin/sing-box
RUN rm -f /etc/apt/sources.list.d/debian.sources && echo 'deb [check-valid-until=no] https://snapshot.debian.org/archive/debian/20260401T000000Z bookworm main' > /etc/apt/sources.list && apt-get update && apt-get install -y --no-install-recommends locales zsh && localedef -i en_US -f UTF-8 en_US.UTF-8 && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /var/lib/dbus && touch /etc/machine-id /var/lib/dbus/machine-id && sing-box version
RUN npm install -g @openai/codex@0.110.0 @anthropic-ai/claude-code@2.1.63 && npm cache clean --force
`
