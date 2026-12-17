import type { ProxyCliInstallAgent } from '../../shared/network/proxy-cli-install'

export type ProxyCliInstallRecipe =
  | { kind: 'script'; url: string; shell: 'posix' | 'windows' }
  | { kind: 'npm'; packageName: string }
  | { kind: 'antigravity' }

type ScriptSources = { posixUrl?: string; windowsUrl?: string }

// Official installer entry points, matching the commands Tavro shows in terminal hints.
const SCRIPT_SOURCES: Partial<Record<ProxyCliInstallAgent, ScriptSources>> = {
  claude: {
    posixUrl: 'https://claude.ai/install.sh',
    windowsUrl: 'https://claude.ai/install.ps1'
  },
  codex: {
    posixUrl: 'https://chatgpt.com/codex/install.sh',
    windowsUrl: 'https://chatgpt.com/codex/install.ps1'
  },
  opencode: { posixUrl: 'https://opencode.ai/install' },
  copilot: { posixUrl: 'https://gh.io/copilot-install' },
  kimi: { posixUrl: 'https://code.kimi.com/kimi-code/install.sh' },
  cursor: { posixUrl: 'https://cursor.com/install' },
  'qwen-code': {
    posixUrl:
      'https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.sh',
    windowsUrl:
      'https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.ps1'
  },
  'mimo-code': {
    posixUrl: 'https://mimo.xiaomi.com/install',
    windowsUrl: 'https://mimo.xiaomi.com/install.ps1'
  },
  devin: {
    posixUrl: 'https://cli.devin.ai/install.sh',
    windowsUrl: 'https://cli.devin.ai/install.ps1'
  },
  goose: {
    posixUrl: 'https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh',
    windowsUrl: 'https://raw.githubusercontent.com/aaif-goose/goose/main/download_cli.ps1'
  },
  kilo: { posixUrl: 'https://kilo.ai/cli/install' }
}

const NPM_PACKAGES: Partial<Record<ProxyCliInstallAgent, string>> = {
  aug: '@augmentcode/auggie',
  codebuddy: '@tencent-ai/codebuddy-code'
}

function antigravityPlatformSupported(platform: NodeJS.Platform, arch: string): boolean {
  return ['darwin', 'linux', 'win32'].includes(platform) && ['x64', 'arm64'].includes(arch)
}

export type ProxyCliInstallRecipeResolution =
  | { ok: true; recipe: ProxyCliInstallRecipe }
  | { ok: false; reason: 'unsupportedPlatform' }

export function resolveProxyCliInstallRecipe(
  agent: ProxyCliInstallAgent,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): ProxyCliInstallRecipeResolution {
  const npmPackage = NPM_PACKAGES[agent]
  if (npmPackage) {
    return { ok: true, recipe: { kind: 'npm', packageName: npmPackage } }
  }
  if (agent === 'antigravity') {
    return antigravityPlatformSupported(platform, arch)
      ? { ok: true, recipe: { kind: 'antigravity' } }
      : { ok: false, reason: 'unsupportedPlatform' }
  }
  const script = SCRIPT_SOURCES[agent]
  if (!script) {
    return { ok: false, reason: 'unsupportedPlatform' }
  }
  if (platform === 'win32') {
    return script.windowsUrl
      ? { ok: true, recipe: { kind: 'script', url: script.windowsUrl, shell: 'windows' } }
      : { ok: false, reason: 'unsupportedPlatform' }
  }
  return script.posixUrl
    ? { ok: true, recipe: { kind: 'script', url: script.posixUrl, shell: 'posix' } }
    : { ok: false, reason: 'unsupportedPlatform' }
}
