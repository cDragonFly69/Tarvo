import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import * as tar from 'tar'
import type { DshPurgePackageSource } from '../../shared/dsh-purge/dsh-purge-provision-offer'

async function readJson(target: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(target, 'utf8'))
  } catch {
    return null
  }
}

/**
 * 包从哪来：本机已有、远端 tarball、或以后的 npm。
 * 解包一律先在临时目录完成并校验，再搬到 profile —— 失败不留半份。
 */
const TARBALL_TIMEOUT_MS = 3 * 60_000
const TARBALL_MAX_BYTES = 64 * 1024 * 1024

/** 下载到临时文件的同时算 sha256：校验不过就不解包，绝不让半份包落到 profile 里。 */
export async function downloadTarball(
  url: string,
  expectedSha256: string,
  targetFile: string
): Promise<void> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TARBALL_TIMEOUT_MS),
    redirect: 'follow'
  })
  if (!response.ok || !response.body) {
    throw new Error(`下载失败：HTTP ${response.status}`)
  }
  const hash = createHash('sha256')
  const sink = createWriteStream(targetFile)
  let bytes = 0
  const reader = response.body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      bytes += value.byteLength
      if (bytes > TARBALL_MAX_BYTES) {
        await reader.cancel()
        throw new Error(`包超过 ${TARBALL_MAX_BYTES} 字节上限`)
      }
      hash.update(value)
      if (!sink.write(value)) {
        await once(sink, 'drain')
      }
    }
  } finally {
    await new Promise<void>((resolve) => sink.end(resolve))
  }
  const actual = hash.digest('hex')
  if (actual !== expectedSha256.toLowerCase()) {
    throw new Error(`sha256 不匹配：期望 ${expectedSha256}，实际 ${actual}`)
  }
}

/** GitHub 归档会多套一层目录；两种布局都要认。 */
export async function resolvePackageRoot(extractedDir: string): Promise<string> {
  const manifestAt = async (dir: string): Promise<boolean> => {
    const raw = await readJson(path.join(dir, 'package.json'))
    return typeof raw === 'object' && raw !== null && Reflect.get(raw, 'name') === 'dsh-purge'
  }
  if (await manifestAt(extractedDir)) {
    return extractedDir
  }
  const entries = await readdir(extractedDir, { withFileTypes: true })
  const dirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  for (const name of dirs) {
    const candidate = path.join(extractedDir, name)
    if (await manifestAt(candidate)) {
      return candidate
    }
  }
  throw new Error('解包后没找到 dsh-purge 的 package.json')
}

/** 解包到临时目录再搬到目标位；中途失败不会在 profile 里留半份。 */
export async function installExtractedTarball(archive: string, target: string): Promise<void> {
  const work = await mkdtemp(path.join(tmpdir(), 'dsh-purge-extract-'))
  try {
    const extracted = path.join(work, 'extracted')
    await mkdir(extracted, { recursive: true })
    // preservePaths: false 会剥掉绝对路径与 ..，解包目录之外写不进去。
    await tar.extract({ file: archive, cwd: extracted, strict: true, preservePaths: false })
    const packageRoot = await resolvePackageRoot(extracted)
    await mkdir(path.dirname(target), { recursive: true })
    await cp(packageRoot, target, { recursive: true, force: true })
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

async function installFromTarball(url: string, sha256: string, target: string): Promise<string> {
  const work = await mkdtemp(path.join(tmpdir(), 'dsh-purge-install-'))
  try {
    const archive = path.join(work, 'package.tgz')
    await downloadTarball(url, sha256, archive)
    await installExtractedTarball(archive, target)
    return `install-package → ${target}（tarball 已校验）`
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

async function installFromLocal(sourcePath: string, target: string): Promise<string> {
  const source = sourcePath.trim()
  const raw = await readFile(path.join(source, 'package.json'), 'utf8').catch(() => null)
  if (raw === null) {
    throw new Error(`source.path 不像 dsh-purge 包：${source}`)
  }
  await mkdir(path.dirname(target), { recursive: true })
  await cp(source, target, { recursive: true, force: true })
  return `install-package → ${target}（本机复制）`
}

/** 统一的入口：按 source.kind 分派，未接的档位直接拒绝。 */
export async function installOfferPackage(
  source: DshPurgePackageSource,
  target: string
): Promise<string> {
  if (source.kind === 'local') {
    return installFromLocal(source.path, target)
  }
  if (source.kind === 'tarball') {
    return installFromTarball(source.url, source.sha256, target)
  }
  throw new Error(`source.kind=${source.kind} 还没接：当前支持 local 与 tarball。`)
}
