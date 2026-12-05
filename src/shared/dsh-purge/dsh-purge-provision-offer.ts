/**
 * 破甲插件的安装契约。Tavro 只认这份结构，不认来源：
 * 以后 Kernex（或任何目录服务）把 offer 递过来，Tavro 按白名单步骤执行。
 */
export type DshPurgePackageSource =
  /** 本机已有一份（默认路径：某个 profile 的 node_modules）。离线、零下载。 */
  | { kind: 'local'; path: string }
  /** 远端 tarball；sha256 必填，装前校验。 */
  | { kind: 'tarball'; url: string; sha256: string }
  /** npm 包名；留给以后走 registry 的路径。 */
  | { kind: 'npm'; name: string; version?: string }

/** 只有这些步骤会被执行；未知步骤一律拒绝，避免契约变成任意脚本入口。 */
export const DSH_PURGE_PROVISION_STEPS = [
  'install-package',
  'register-bundle',
  'install-skills',
  'apply-host-patch'
] as const

export type DshPurgeProvisionStep = (typeof DSH_PURGE_PROVISION_STEPS)[number]

export type DshPurgeProvisionOffer = {
  schemaVersion: 1
  id: string
  version: string
  displayName: string
  summary?: string
  /** 授权必须随 offer 一起下发：装之前要给人看，不能藏。 */
  license: { name: string; url?: string; summary?: string }
  source: DshPurgePackageSource
  /** 装进哪些 dsh profile；Tavro 的 DSH 会话跑 acp。 */
  profiles: readonly string[]
  steps: readonly DshPurgeProvisionStep[]
  requiresHostRestart: boolean
  provider: { id: string; endpoint?: string }
}

export type DshPurgeOfferParseResult =
  | { ok: true; offer: DshPurgeProvisionOffer }
  | { ok: false; reason: string }

const KNOWN_STEPS: ReadonlySet<string> = new Set(DSH_PURGE_PROVISION_STEPS)

function isStep(value: unknown): value is DshPurgeProvisionStep {
  return typeof value === 'string' && KNOWN_STEPS.has(value)
}

const PROFILE_NAME = /^[a-z0-9][a-z0-9-]*$/
const ID = /^[a-z0-9][a-z0-9-]*$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, field: string, problems: string[]): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    problems.push(`${field} 必须是非空字符串`)
    return ''
  }
  return value.trim()
}

function parseSource(value: unknown, problems: string[]): DshPurgePackageSource | null {
  const source = isRecord(value) ? value : null
  if (!source) {
    problems.push('source 必须是对象')
    return null
  }
  const kind = source.kind
  if (kind === 'local') {
    return { kind, path: text(source.path, 'source.path', problems) }
  }
  if (kind === 'tarball') {
    const url = text(source.url, 'source.url', problems)
    const sha256 = text(source.sha256, 'source.sha256', problems)
    if (sha256 && !/^[a-f0-9]{64}$/i.test(sha256)) {
      problems.push('source.sha256 必须是 64 位十六进制')
    }
    if (url && !/^https:\/\//i.test(url)) {
      problems.push('source.url 必须是 https')
    }
    return { kind, url, sha256 }
  }
  if (kind === 'npm') {
    const version = typeof source.version === 'string' ? source.version.trim() : undefined
    return {
      kind,
      name: text(source.name, 'source.name', problems),
      ...(version ? { version } : {})
    }
  }
  problems.push(`source.kind 不支持：${String(kind)}`)
  return null
}

function parseSteps(value: unknown, problems: string[]): DshPurgeProvisionStep[] {
  if (!Array.isArray(value) || value.length === 0) {
    problems.push('steps 必须是非空数组')
    return []
  }
  const steps: DshPurgeProvisionStep[] = []
  for (const entry of value) {
    if (!isStep(entry)) {
      problems.push(`steps 里有未知步骤：${String(entry)}`)
      continue
    }
    if (!steps.includes(entry)) {
      steps.push(entry)
    }
  }
  return steps
}

function parseProfiles(value: unknown, problems: string[]): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    problems.push('profiles 必须是非空数组')
    return []
  }
  const profiles: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string' || !PROFILE_NAME.test(entry)) {
      problems.push(`profiles 里有非法名字：${String(entry)}`)
      continue
    }
    if (!profiles.includes(entry)) {
      profiles.push(entry)
    }
  }
  return profiles
}

/** 远端来的 JSON 一律先过这里：结构不对就整份拒绝，不做部分采信。 */
export function parseDshPurgeProvisionOffer(value: unknown): DshPurgeOfferParseResult {
  const root = isRecord(value) ? value : null
  if (!root) {
    return { ok: false, reason: 'offer 必须是对象' }
  }
  if (root.schemaVersion !== 1) {
    return { ok: false, reason: `不支持的 schemaVersion：${String(root.schemaVersion)}` }
  }
  const problems: string[] = []
  const id = text(root.id, 'id', problems)
  if (id && !ID.test(id)) {
    problems.push('id 必须是 kebab-case')
  }
  const license = isRecord(root.license) ? root.license : null
  if (!license) {
    problems.push('license 必须是对象')
  }
  const provider = isRecord(root.provider) ? root.provider : null
  if (!provider) {
    problems.push('provider 必须是对象')
  }
  const offer: DshPurgeProvisionOffer = {
    schemaVersion: 1,
    id,
    version: text(root.version, 'version', problems),
    displayName: text(root.displayName, 'displayName', problems),
    summary: typeof root.summary === 'string' ? root.summary : undefined,
    license: {
      name: license ? text(license.name, 'license.name', problems) : '',
      url: license && typeof license.url === 'string' ? license.url : undefined,
      summary: license && typeof license.summary === 'string' ? license.summary : undefined
    },
    source: parseSource(root.source, problems) ?? { kind: 'local', path: '' },
    profiles: parseProfiles(root.profiles, problems),
    steps: parseSteps(root.steps, problems),
    requiresHostRestart: root.requiresHostRestart === true,
    provider: {
      id: provider ? text(provider.id, 'provider.id', problems) : '',
      endpoint: provider && typeof provider.endpoint === 'string' ? provider.endpoint : undefined
    }
  }
  if (problems.length > 0) {
    return { ok: false, reason: problems.join('；') }
  }
  return { ok: true, offer }
}
