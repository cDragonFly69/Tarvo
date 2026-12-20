import { cp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import {
  parseDshPurgeProvisionOffer,
  type DshPurgeProvisionOffer,
  type DshPurgeProvisionStep
} from '../../shared/dsh-purge/dsh-purge-provision-offer'
import { assertHarnessBundle, desktopBundleCandidates, resolvePkgRoot } from './dsh-purge-gate'
import { installOfferPackage } from './dsh-purge-package-source'
import { applyDshPurgeToHarness } from './dsh-purge-host-apply'

/**
 * 安装插槽。Tavro 不认识 Kernex，只认识 offer：谁把这份 JSON 递过来都行——
 * 现在读本地文件，以后接远端目录服务只换 readOffer 的实现。
 */
export type DshPurgeProvisionState = {
  offer: DshPurgeProvisionOffer | null
  offerError: string | null
  /** 目标 profile 里已经有包。 */
  installed: boolean
  /** 宿主已解包（补丁能写进去）。 */
  hostUnpacked: boolean
  /** 该 profile 的 bundles 里已经登记过。 */
  registered: boolean
}

type ProvisionContext = {
  dshHome: string
  bundle: string
  pkgRoot: string
  packageName?: string
}

function dshHomePath(): string {
  return process.env.DSH_HOME?.trim() || path.join(homedir(), '.dsh')
}

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target)
    return true
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return false
    }
    throw error
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? { ...value }
    : undefined
}

async function readJson(target: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(target, 'utf8'))
  } catch (error) {
    if (error instanceof SyntaxError || isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  }
}

/** 本地 offer 位置：显式文件 > $DSH_HOME/dsh-purge/offer.json。远端留给下一步。 */
export async function readOffer(): Promise<{
  offer: DshPurgeProvisionOffer | null
  error: string | null
}> {
  if (process.env.DSH_PURGE_OFFER_URL?.trim()) {
    return { offer: null, error: '远端 offer 尚未接：先用 DSH_PURGE_OFFER_FILE 或 offer.json。' }
  }
  const file =
    process.env.DSH_PURGE_OFFER_FILE?.trim() || path.join(dshHomePath(), 'dsh-purge', 'offer.json')
  if (!(await exists(file))) {
    return { offer: null, error: null }
  }
  const raw = await readJson(file)
  if (raw === null) {
    return { offer: null, error: `${file} 不是合法 JSON` }
  }
  const parsed = parseDshPurgeProvisionOffer(raw)
  return parsed.ok ? { offer: parsed.offer, error: null } : { offer: null, error: parsed.reason }
}

const LEGACY_PACKAGE = 'dsh-purge'
const COMMUNITY_PACKAGE = 'dsh-purge-community'
const PURGE_PACKAGES = [COMMUNITY_PACKAGE, LEGACY_PACKAGE] as const

function profileDir(dshHome: string, profile: string, packageName = LEGACY_PACKAGE): string {
  return path.join(dshHome, 'profiles', profile, 'node_modules', packageName)
}

async function installedCorePresent(dshHome: string, profile: string): Promise<boolean> {
  for (const packageName of PURGE_PACKAGES) {
    if (await exists(path.join(profileDir(dshHome, profile, packageName), 'lib', 'core.js'))) {
      return true
    }
  }
  return false
}

async function registeredInProfile(dshHome: string, profile: string): Promise<boolean> {
  const manifest = asRecord(await readJson(path.join(dshHome, 'profiles', profile, 'package.json')))
  if (!manifest) {
    return false
  }
  const dsh = asRecord(manifest.dsh)
  const profileNode = asRecord(dsh?.profile)
  const bundles = profileNode?.bundles
  return (
    Array.isArray(bundles) &&
    bundles.some((name) => (PURGE_PACKAGES as readonly string[]).includes(name as string))
  )
}

export async function readProvisionState(): Promise<DshPurgeProvisionState> {
  const { offer, error } = await readOffer()
  const dshHome = dshHomePath()
  const profile = offer?.profiles[0] ?? 'acp'
  const bundle = desktopBundleCandidates().find((candidate) => candidate.length > 0) ?? ''
  const hostUnpacked = bundle
    ? await exists(
        path.join(bundle, 'Contents', 'Resources', 'app', 'dsh', 'node_modules', '@deepseek-ai')
      )
    : false
  return {
    offer,
    offerError: error,
    installed: await installedCorePresent(dshHome, profile),
    hostUnpacked,
    registered: await registeredInProfile(dshHome, profile)
  }
}

/** 只算不写：UI 拿它显示“将要做什么”，也用它挡掉没接的档位。 */
export function planProvision(
  offer: DshPurgeProvisionOffer,
  context: ProvisionContext
): { step: DshPurgeProvisionStep; target: string; supported: boolean }[] {
  return offer.steps.map((step) => {
    if (step === 'install-package') {
      const target = profileDir(context.dshHome, offer.profiles[0] ?? 'acp', context.packageName)
      return { step, target, supported: offer.source.kind !== 'npm' }
    }
    if (step === 'register-bundle') {
      return {
        step,
        target: path.join(context.dshHome, 'profiles', offer.profiles[0] ?? 'acp', 'package.json'),
        supported: true
      }
    }
    if (step === 'install-skills') {
      return { step, target: path.join(context.dshHome, 'skills'), supported: true }
    }
    return { step, target: context.bundle, supported: true }
  })
}

async function installPackage(offer: DshPurgeProvisionOffer, target: string): Promise<string> {
  return installOfferPackage(offer.source, target)
}

async function sourcePackageName(offer: DshPurgeProvisionOffer): Promise<string> {
  if (offer.source.kind !== 'local') {
    return LEGACY_PACKAGE
  }
  const raw = asRecord(await readJson(path.join(offer.source.path, 'package.json')))
  return typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim() : LEGACY_PACKAGE
}

async function registerBundle(
  dshHome: string,
  profile: string,
  packageName: string
): Promise<string> {
  const manifestPath = path.join(dshHome, 'profiles', profile, 'package.json')
  const manifest = asRecord(await readJson(manifestPath))
  if (!manifest) {
    throw new Error(`${manifestPath} 读不出来，profile 可能还没初始化`)
  }
  await writeFile(`${manifestPath}.bak-${Date.now()}`, `${JSON.stringify(manifest, null, 2)}\n`)
  const dsh = asRecord(manifest.dsh) ?? {}
  const profileNode = asRecord(dsh.profile) ?? {}
  const bundles = Array.isArray(profileNode.bundles)
    ? profileNode.bundles.filter((item): item is string => typeof item === 'string')
    : []
  const nextBundles = bundles.filter(
    (name) => !(PURGE_PACKAGES as readonly string[]).includes(name) || name === packageName
  )
  if (!nextBundles.includes(packageName)) {
    nextBundles.push(packageName)
  }
  profileNode.bundles = nextBundles
  dsh.profile = profileNode
  manifest.dsh = dsh
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  return `register-bundle → ${nextBundles.join(', ')}`
}

async function installSkills(dshHome: string, pkgRoot: string): Promise<string> {
  const source = path.join(pkgRoot, 'skills')
  if (!(await exists(source))) {
    return 'install-skills → 包里没有 skills/，跳过'
  }
  const target = path.join(dshHome, 'skills')
  await mkdir(target, { recursive: true })
  const entries = await readdir(source, { withFileTypes: true })
  const copied: string[] = []
  for (const entry of entries.filter((item) => item.isDirectory())) {
    await cp(path.join(source, entry.name), path.join(target, entry.name), {
      recursive: true,
      force: true
    })
    copied.push(entry.name)
  }
  return `install-skills → ${copied.join(', ') || '（空）'}`
}

export type DshPurgeProvisionResult =
  | { ok: true; log: readonly string[] }
  | { ok: false; log: readonly string[]; reason: string }

/**
 * 按 offer 的白名单步骤执行。每一步写完才进下一步；出错立即停，已完成的步骤不回滚
 * （它们都是可重入的：复制、登记、写补丁）。
 */
export async function provisionDshPurge(
  offer: DshPurgeProvisionOffer
): Promise<DshPurgeProvisionResult> {
  const dshHome = dshHomePath()
  const profile = offer.profiles[0] ?? 'acp'
  const bundle = desktopBundleCandidates()[0] ?? ''
  const log: string[] = []
  if (!bundle) {
    return { ok: false, log, reason: '这台机器没装 DeepSeek Harness，破甲无处可落。' }
  }
  const packageName = await sourcePackageName(offer)
  const targetDir = profileDir(dshHome, profile, packageName)
  await assertHarnessBundle(
    path.join(bundle, 'Contents', 'Resources', 'app', 'dsh', 'node_modules', '@deepseek-ai')
  )
  const plan = planProvision(offer, { dshHome, bundle, pkgRoot: targetDir, packageName })
  const unsupported = plan.filter((item) => !item.supported)
  if (unsupported.length > 0) {
    return {
      ok: false,
      log,
      reason: `这些步骤当前不支持：${unsupported.map((item) => item.step).join(', ')}`
    }
  }
  try {
    for (const step of offer.steps) {
      if (step === 'install-package') {
        log.push(await installPackage(offer, targetDir))
      } else if (step === 'register-bundle') {
        log.push(await registerBundle(dshHome, profile, packageName))
      } else if (step === 'install-skills') {
        log.push(await installSkills(dshHome, targetDir))
      } else if (step === 'apply-host-patch') {
        const pkgRoot = await resolvePkgRoot({ dshPurgePkgRoot: targetDir })
        if (!pkgRoot) {
          throw new Error('包已复制但解析不到包根，宿主补丁跳过。')
        }
        const applied = await applyDshPurgeToHarness(bundle, pkgRoot)
        log.push(`apply-host-patch → ${applied.ok ? 'ok' : 'incomplete'}`)
        for (const line of applied.output.split('\n')) {
          log.push(`  ${line}`)
        }
        if (!applied.ok) {
          return { ok: false, log, reason: '宿主补丁没打全，见上面几行。' }
        }
      }
    }
  } catch (cause: unknown) {
    return { ok: false, log, reason: cause instanceof Error ? cause.message : String(cause) }
  }
  return { ok: true, log }
}
