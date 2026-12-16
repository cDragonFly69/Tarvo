import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, copyFile, mkdir, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import {
  TAVROD_MOBILE_WEB_DIR,
  TAVROD_MOBILE_WEB_MANIFEST,
  TAVROD_NODE_RUNTIME_MARKER_FILENAME,
  TAVROD_SERVER_TARGET_FILENAME,
  TAVROD_TEMPLATE_MANIFEST_FILENAME,
  TAVROD_TEMPLATE_TARGETS_DIR,
  TAVROD_VERSION_FILENAME,
  compareCodeUnits,
  isTavrodExecutableArtifact,
  isTavrodMobileWebAssetPath,
  tavrodArtifactFilenames,
  tavrodTemplateCommonFilenames,
  tavrodTemplatePackagedRipgrep,
  tavrodTemplateTargetFilenames
} from '../../../shared/remote-runtime/tavrod-distribution/tavrod-artifacts'
import {
  pinnedNodeRuntimeAsset,
  type NodeRuntimeTarget
} from '../../../shared/node-runtime/node-runtime-pin'
import { findTavrodCachePath } from '../../node-runtime/tavrod-cache-path'
import type { PinnedRuntimeMaterializeOptions } from '../../node-runtime/pinned-runtime-materializer'
import { readTavrodArtifactVerificationRecord } from './tavrod-artifact-verification-record'
import { tavrodArtifactSlotName } from './tavrod-artifact-slot-name'
import {
  isCompleteArtifact,
  rememberVerification,
  sameHashes,
  signSlot,
  slotMatchesRecord,
  verifiedArtifactIdentity,
  type ArtifactSource,
  type ExpectedSha256
} from './tavrod-artifact-source-verification'
import {
  TavrodTemplateManifestSchema,
  type TavrodTemplateManifest
} from './tavrod-template-manifest'
import {
  TavrodArtifactsUnavailableError,
  TavrodHostUnsupportedError
} from '../diagnostics/tavrod-host-unavailable'

type MaterializeOptions = PinnedRuntimeMaterializeOptions & {
  templateDir?: string
  cacheRoot?: string
  /** WSL wake only: trust recorded stat signatures instead of rehashing bytes. */
  trustVerificationRecord?: boolean
}

const materializations = new Map<string, Promise<string>>()
// Retain handed-out slots: concurrent deployments may still be reading them.
const materializedVersions = new Set<string>()

export function materializedTavrodArtifactVersions(): ReadonlySet<string> {
  return materializedVersions
}

/** Reference the runtime separately from the verified slot. */
export async function materializeTavrodArtifact(
  target: NodeRuntimeTarget,
  options: MaterializeOptions = {}
): Promise<string> {
  options.signal?.throwIfAborted()
  const templateDir = options.templateDir ?? resolveTavrodTemplateDir()
  const cacheRoot =
    options.cacheRoot ?? join(getAppEnvironment().getPath('userData'), 'tavrod-artifacts')
  const trustVerificationRecord = options.trustVerificationRecord === true
  // SSH/local callers must not join fills that trust verification records.
  const key = `${templateDir}\0${cacheRoot}\0${target}\0${trustVerificationRecord}`
  const existing = materializations.get(key)
  if (existing) {
    return waitForPromiseWithSignal(existing, options.signal)
  }
  // Cancellation detaches one caller; the bounded cache fill still serves other deployments.
  const pending = assembleTavrodArtifact({
    templateDir,
    cacheRoot,
    target,
    trustVerificationRecord
  }).finally(() => materializations.delete(key))
  materializations.set(key, pending)
  return waitForPromiseWithSignal(pending, options.signal)
}

export async function assembleTavrodArtifact(args: {
  templateDir: string
  cacheRoot: string
  target: NodeRuntimeTarget
  manifest?: TavrodTemplateManifest
  now?: () => number
  /** Disabled for SSH/local serve: hash every launch without reading/writing records. */
  trustVerificationRecord?: boolean
}): Promise<string> {
  const trust = args.trustVerificationRecord === true
  const manifest = args.manifest ?? (await readTemplateManifest(args.templateDir))
  const mobileWebAssets = templateMobileWebAssets(manifest)
  const sources = artifactSources(args.templateDir, args.target, manifest, mobileWebAssets)
  const expected = expectedTemplateSha256(args.target, manifest, mobileWebAssets)
  const targetRoot = join(args.cacheRoot, args.target)
  const nowMs = (args.now ?? Date.now)()
  const record = trust ? await readTavrodArtifactVerificationRecord(targetRoot) : null
  const identity = await verifiedArtifactIdentity(sources, expected, record, nowMs, trust)
  await verifyTemplateMarkers(args.templateDir, args.target)
  const { fullVersion, sourceHashes } = identity
  const recordedSlot =
    record && record.contentDigest === identity.contentDigest && sameHashes(record, sourceHashes)
      ? record.slot
      : null
  let slotFromRecord = false
  const cached = await findTavrodCachePath(
    (attempt) => join(targetRoot, tavrodArtifactSlotName(fullVersion, attempt)),
    async (path) => {
      slotFromRecord = await slotMatchesRecord(path, fullVersion, sources, recordedSlot, nowMs)
      return slotFromRecord || isCompleteArtifact(path, fullVersion, sources, sourceHashes)
    }
  )
  const targetDir = cached.path
  materializedVersions.add(fullVersion)
  if (cached.verified) {
    const now = new Date()
    await utimes(targetDir, now, now).catch(() => undefined)
    if (trust) {
      const slot = slotFromRecord ? recordedSlot : await signSlot(targetDir, sources, nowMs)
      await rememberVerification(targetRoot, record, identity, slot)
    }
    return targetDir
  }
  await mkdir(targetRoot, { recursive: true })
  const stagingDir = join(targetRoot, `.staging-${process.pid}-${randomUUID()}`)
  try {
    for (const source of sources) {
      const destination = join(stagingDir, source.filename)
      await mkdir(dirname(destination), { recursive: true })
      await copyFile(source.path, destination)
      if (source.executable && !args.target.startsWith('win32-')) {
        await chmod(destination, 0o755)
      }
    }
    await writeFile(join(stagingDir, TAVROD_VERSION_FILENAME), `${fullVersion}\n`, { mode: 0o600 })
    if (!(await isCompleteArtifact(stagingDir, fullVersion, sources, sourceHashes))) {
      throw new Error('Tavrod artifact sources changed while copying')
    }
    try {
      await rename(stagingDir, targetDir)
    } catch (error) {
      if (!(await isCompleteArtifact(targetDir, fullVersion, sources, sourceHashes))) {
        throw new Error(`Tavrod artifact cache entry is unavailable or corrupted: ${targetDir}`, {
          cause: error
        })
      }
    }
    if (trust) {
      // Fresh copies are unsettled, so the next launch must hash again.
      await rememberVerification(targetRoot, record, identity, null)
    }
    return targetDir
  } finally {
    await rm(stagingDir, { recursive: true, force: true })
  }
}

function artifactSources(
  templateDir: string,
  target: NodeRuntimeTarget,
  manifest: TavrodTemplateManifest,
  mobileWebAssets: readonly string[]
): ArtifactSource[] {
  const targetDir = join(templateDir, TAVROD_TEMPLATE_TARGETS_DIR, target)
  const targetManifest = manifest.targets[target]
  if (!targetManifest) {
    throw new TavrodHostUnsupportedError(`Packaged tavrod template does not support ${target}`)
  }
  const packagedRipgrep = tavrodTemplatePackagedRipgrep(
    manifest.schemaVersion,
    target,
    targetManifest.packagedRipgrep
  )
  const targetFiles = new Set(tavrodTemplateTargetFilenames(target))
  const required = tavrodArtifactFilenames(target, mobileWebAssets).map((filename) => ({
    filename,
    path: join(
      filename === packagedRipgrep
        ? dirname(templateDir)
        : targetFiles.has(filename)
          ? targetDir
          : templateDir,
      ...filename.split('/')
    ),
    executable: isTavrodExecutableArtifact(filename)
  }))
  if (!targetManifest.browserName) {
    return required
  }
  return [
    ...required,
    {
      filename: targetManifest.browserName,
      path: join(
        targetManifest.packagedBrowser ? dirname(templateDir) : targetDir,
        targetManifest.browserName
      ),
      executable: true
    }
  ]
}

function expectedTemplateSha256(
  target: NodeRuntimeTarget,
  manifest: TavrodTemplateManifest,
  mobileWebAssets: readonly string[]
): Map<string, ExpectedSha256> {
  const targetManifest = manifest.targets[target]
  if (!targetManifest) {
    throw new TavrodHostUnsupportedError(`Packaged tavrod template does not support ${target}`)
  }
  const expected = new Map<string, ExpectedSha256>()
  for (const filename of tavrodTemplateCommonFilenames(mobileWebAssets)) {
    const sha256 = manifest.commonSha256[filename]
    if (!sha256) {
      throw new Error(`Packaged tavrod template manifest omits ${filename}`)
    }
    expected.set(filename, { sha256, label: `tavrod template ${filename}` })
  }
  for (const filename of tavrodTemplateTargetFilenames(target)) {
    const sha256 = targetManifest.files[filename]
    if (!sha256) {
      throw new Error(`Packaged tavrod template manifest omits ${target} ${filename}`)
    }
    expected.set(filename, { sha256, label: `${target} ${filename}` })
  }
  if (targetManifest.browserName && targetManifest.browserSha256) {
    // Browser names must not override required-file digests.
    if (expected.has(targetManifest.browserName)) {
      throw new Error(`Packaged tavrod template ${target} browser name collides with a slot file`)
    }
    expected.set(targetManifest.browserName, {
      sha256: targetManifest.browserSha256,
      label: `${target} browser`
    })
  }
  return expected
}

/** Read asset names from the verified template manifest without extra WSL-wake file reads. */
function templateMobileWebAssets(manifest: TavrodTemplateManifest): string[] {
  const prefix = `${TAVROD_MOBILE_WEB_DIR}/`
  const assets = Object.keys(manifest.commonSha256).filter(
    (filename) => filename.startsWith(prefix) && filename !== TAVROD_MOBILE_WEB_MANIFEST
  )
  // Asset names become slot copy destinations; reject paths that escape.
  const unsafe = assets.find(
    (filename) => !isTavrodMobileWebAssetPath(filename.slice(prefix.length))
  )
  if (unsafe) {
    throw new Error(`Packaged tavrod template names an unsafe page asset: ${unsafe}`)
  }
  return assets.sort(compareCodeUnits)
}

async function readTemplateManifest(templateDir: string): Promise<TavrodTemplateManifest> {
  return TavrodTemplateManifestSchema.parse(
    JSON.parse(await readFile(join(templateDir, TAVROD_TEMPLATE_MANIFEST_FILENAME), 'utf8'))
  )
}

async function verifyTemplateMarkers(
  templateDir: string,
  target: NodeRuntimeTarget
): Promise<void> {
  const targetDir = join(templateDir, TAVROD_TEMPLATE_TARGETS_DIR, target)
  if ((await readFile(join(targetDir, TAVROD_SERVER_TARGET_FILENAME), 'utf8')).trim() !== target) {
    throw new Error(`Packaged tavrod template target identity does not match ${target}`)
  }
  // Match this client’s runtime pin: it is the runtime the client will upload.
  const runtimeReference = await readFile(
    join(targetDir, TAVROD_NODE_RUNTIME_MARKER_FILENAME),
    'utf8'
  )
  if (runtimeReference.trim() !== pinnedNodeRuntimeAsset(target).executableSha256) {
    throw new Error(`Packaged tavrod template ${target} does not reference the pinned Node`)
  }
}

export function getTavrodTemplateCandidates(): string[] {
  const candidates: string[] = []
  if (process.env.TAVRO_TAVROD_TEMPLATE_PATH) {
    candidates.push(process.env.TAVRO_TAVROD_TEMPLATE_PATH)
  }
  if (process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'tavrod-template'))
  }
  const appPath = getAppEnvironment().getAppPath()
  candidates.push(
    join(appPath, 'out', 'tavrod-template'),
    join(appPath, 'resources', 'tavrod-template')
  )
  return [...new Set(candidates)]
}

// A directory without its manifest is an empty or interrupted copy, not a usable server template.
function isTavrodTemplateDir(candidate: string): boolean {
  return existsSync(join(candidate, TAVROD_TEMPLATE_MANIFEST_FILENAME))
}

export function hasTavrodTemplate(): boolean {
  return getTavrodTemplateCandidates().some(isTavrodTemplateDir)
}

function resolveTavrodTemplateDir(): string {
  const found = getTavrodTemplateCandidates().find(isTavrodTemplateDir)
  if (!found) {
    throw new TavrodArtifactsUnavailableError('The packaged tavrod deployment template is missing')
  }
  return found
}

export function resetTavrodArtifactMaterializationsForTests(): void {
  materializations.clear()
}
