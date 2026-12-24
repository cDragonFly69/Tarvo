import { runProcess } from '@tavro/process-host'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { ShieldVmRuntimeStatus as Status } from '../../../../shared/security/shield-types'
import { startSpan } from '../../../observability/tracer'
import {
  detectInstalledVmAppName,
  detectVmInstallation,
  type VmInstallationInfo
} from './shield-vm-installation-detect'

export { detectInstalledVmAppName, detectVmInstallation, type VmInstallationInfo }

export const image = 'tavro-shield:3.5.0'
// Bump when the image recipe changes (CLI installs, locales) so an old/partial
// image left on the host is treated as not ready and gets rebuilt by setup.
export const imageRecipe = 'shield-image-6'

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

// "id|recipe" from one inspect call; fail closed when the id is missing or the recipe is stale.
const imageIdAndRecipe = '{{.Id}}|{{index .Config.Labels "tavro.shield.recipe"}}'
function imageMatchesRecipe(inspected: string | null): boolean {
  const split = inspected?.indexOf('|') ?? -1
  if (!inspected || split <= 0) {
    return false
  }
  return inspected.slice(split + 1) === imageRecipe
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
      const inspected = server
        ? await docker('image', 'inspect', '--format', imageIdAndRecipe, image)
        : null
      const available = imageMatchesRecipe(inspected)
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

type BootstrapDeps = {
  probe?: typeof probeShieldVmRuntime
  run?: (file: string, args: string[], input?: string) => Promise<string>
  detect?: () => Promise<VmInstallationInfo>
  onProgress?: (message: string) => void
}

let inflightBootstrap: Promise<Status> | null = null

// Single-flight: concurrent senders and one-click setup share one docker build for the tag.
export function bootstrapShieldVm(deps: BootstrapDeps = {}): Promise<Status> {
  if (inflightBootstrap) {
    return inflightBootstrap
  }
  const task = runBootstrap(deps).finally(() => {
    if (inflightBootstrap === task) {
      inflightBootstrap = null
    }
  })
  inflightBootstrap = task
  return task
}

export function resetShieldVmBootstrapForTests(): void {
  inflightBootstrap = null
}

async function runBootstrap(deps: BootstrapDeps): Promise<Status> {
  const probe = deps.probe ?? probeShieldVmRuntime
  const run = deps.run ?? execute
  const detect = deps.detect ?? detectVmInstallation
  const status = await probe()
  if (status.state === 'running' && !status.available && status.vmName) {
    deps.onProgress?.('正在自动更新隔离运行环境，请稍候…')
    const started = Date.now()
    const installation = await detect()
    const dockerProgram = installation.dockerCliPath ?? 'docker'
    try {
      await run(
        dockerProgram,
        ['--host', dockerHost(status.vmName, status.backend), 'build', '-t', image, '-'],
        shieldDockerfile
      )
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      startSpan('shield.vm.bootstrap', {
        attributes: {
          durationMs: Date.now() - started,
          reason: rebuildReason(message)?.key ?? 'other'
        }
      }).fail(message)
      console.warn(`[shield] vm image rebuild failed after ${Date.now() - started}ms: ${message}`)
      throw new Error(plainRebuildFailure(message))
    }
    return probe()
  }
  return status
}

const rebuildReasons = [
  {
    key: 'timeout',
    pattern: /timeout|timed out/i,
    text: '自动更新隔离运行环境超时，请检查网络连接后点击重试。'
  },
  {
    key: 'network',
    pattern: /resolve|dial tcp|tls|unreachable|connection refused|no such host|pull access/i,
    text: '自动更新隔离运行环境时无法下载所需文件，请检查网络连接后点击重试。'
  }
] as const
const rebuildReason = (detail: string) => rebuildReasons.find((r) => r.pattern.test(detail))
// Technical diagnostics stay in the trace log; callers only see what the user can act on.
export const plainRebuildFailure = (detail: string): string =>
  rebuildReason(detail)?.text ??
  '自动更新隔离运行环境失败，请稍候点击重试；多次失败请检查磁盘空间和网络连接。'

export const shieldDockerfile = `FROM ghcr.io/sagernet/sing-box:v1.12.12 AS gateway
FROM node:24.14.0-bookworm
LABEL tavro.shield.recipe="${imageRecipe}"
COPY --from=gateway /usr/local/bin/sing-box /usr/local/bin/sing-box
RUN rm -f /etc/apt/sources.list.d/debian.sources && echo 'deb [check-valid-until=no] https://snapshot.debian.org/archive/debian/20260401T000000Z bookworm main' > /etc/apt/sources.list && apt-get update && apt-get install -y --no-install-recommends locales zsh git ripgrep python3 curl ca-certificates && localedef -i en_US -f UTF-8 en_US.UTF-8 && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /var/lib/dbus && touch /etc/machine-id /var/lib/dbus/machine-id && sing-box version
RUN npm install -g @openai/codex@0.110.0 @anthropic-ai/claude-code@2.1.63 pnpm@12.18.0 && npm cache clean --force
RUN set -eux; \\
  case "$(dpkg --print-architecture)" in \\
    arm64) AGY_ARCH=linux-arm; AGY_FILE=cli_linux_arm64.tar.gz; AGY_SHA=5c5bdf9015fb5df32726e4e79d87ff19739288135281958f8c79291e2b14421283a454c3933600cc11dc0e4bc905bc62103d09df5b53046604afea968a35d05d;; \\
    amd64) AGY_ARCH=linux-x64; AGY_FILE=cli_linux_x64.tar.gz; AGY_SHA=97ce6d696c04f8cc871a92097c043e0f9d092298963a7ec2af8d9b5f72d83dc2b62ebb067fbf2ab8d4d06bbabb91408504dbfd24f93f557fd39d40088cdae971;; \\
    *) exit 1;; \\
  esac; \\
  curl -fsSL --proto '=https' --tlsv1.2 -o /tmp/agy.tgz "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.2-5702762789470208/\${AGY_ARCH}/\${AGY_FILE}"; \\
  echo "\${AGY_SHA}  /tmp/agy.tgz" | sha512sum -c -; \\
  tar -xzf /tmp/agy.tgz -C /tmp antigravity; \\
  install -m 0755 -o root -g root /tmp/antigravity /usr/local/bin/agy; \\
  rm -f /tmp/agy.tgz; rm -rf /tmp/antigravity; agy --version
RUN set -eux; \\
  case "$(dpkg --print-architecture)" in arm64) GROK_ARCH=arm64;; amd64) GROK_ARCH=x64;; *) exit 1;; esac; \\
  curl -fsSL --proto '=https' --tlsv1.2 -o /tmp/grok.tgz "https://registry.npmjs.org/@xai-official/grok-linux-\${GROK_ARCH}/-/grok-linux-\${GROK_ARCH}-1.0.70.tgz"; \\
  tar -xzf /tmp/grok.tgz -C /tmp package/bin/grok.br; \\
  node -e "const fs=require('fs'),z=require('zlib');fs.writeFileSync('/usr/local/bin/grok',z.brotliDecompressSync(fs.readFileSync('/tmp/package/bin/grok.br')),{mode:0o755})"; \\
  rm -rf /tmp/grok.tgz /tmp/package; grok --version
`
