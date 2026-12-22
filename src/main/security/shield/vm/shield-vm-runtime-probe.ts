import { runProcess } from '@tavro/process-host'
import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ShieldVmRuntimeStatus as Status } from '../../../../shared/security/shield-types'

export const image = 'tavro-shield:3.5.0'
export const hostEnv: Record<string, string> = {
  HOME: homedir(),
  // Do not inherit Docker contexts or automatic proxy injection from ~/.docker/config.json.
  DOCKER_CONFIG: '/var/empty',
  PATH: `/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/Applications/Docker.app/Contents/Resources/bin:${join(
    homedir(),
    '.orbstack/bin'
  )}`
}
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
    env: hostEnv,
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
export async function detectInstalledVmAppName(
  platform = process.platform,
  checkAccess: (path: string) => Promise<void> = (p) => access(p)
): Promise<'OrbStack' | 'Docker' | undefined> {
  if (platform !== 'darwin') {
    return undefined
  }
  const userAppsDir = join(homedir(), 'Applications')
  const candidates: readonly { appName: 'OrbStack' | 'Docker'; path: string }[] = [
    { appName: 'OrbStack', path: '/Applications/OrbStack.app' },
    { appName: 'OrbStack', path: join(userAppsDir, 'OrbStack.app') },
    { appName: 'Docker', path: '/Applications/Docker.app' },
    { appName: 'Docker', path: join(userAppsDir, 'Docker.app') }
  ]
  for (const candidate of candidates) {
    const exists = await checkAccess(candidate.path).then(
      () => true,
      () => false
    )
    if (exists) {
      return candidate.appName
    }
  }
  return undefined
}

export async function probeShieldVmRuntime(
  run = execute,
  platform = process.platform,
  arch = process.arch
): Promise<Status> {
  const installedAppName = await detectInstalledVmAppName(platform)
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
  const [lima, orb, client] = await Promise.all([
    arch === 'arm64' ? read('limactl', 'list', '--json') : null,
    read('orbctl', 'version').then((v) => v ?? read('orb', '--version')),
    read('docker', '--version')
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
  if (orb) {
    candidates.push(['orbstack', 'orbstack', orb, 'orbctl start'])
  }
  if (client) {
    for (const name of ['desktop-linux', 'colima', 'default']) {
      candidates.push([
        'container',
        name,
        client,
        name === 'colima' ? 'colima start' : '启动 Docker Desktop 或 Colima'
      ])
    }
  }
  const results = await Promise.all(
    candidates.map(async ([backend, vmName, version, hint]): Promise<Status> => {
      const docker = (...args: string[]) =>
        read('docker', '--host', dockerHost(vmName, backend), ...args)
      const server = client && (await docker('version', '--format', '{{.Server.Version}}'))
      const available = Boolean(
        server && (await docker('image', 'inspect', '--format', '{{.Id}}', image))
      )
      return {
        networkMode: 'transparent-tun',
        available,
        backend,
        vmName,
        version: server || version,
        state: server ? 'running' : 'stopped',
        ...(installedAppName ? { installedAppName } : {}),
        installHint: available
          ? ''
          : server
            ? '点击初始化，构建 Tavro Shield Linux 镜像'
            : client
              ? hint
              : 'brew install docker'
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
    await execute(
      'docker',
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
