import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  ImageStudioAccount,
  StudioAspectRatio,
  StudioImageQuality,
  StudioReferenceImageInput
} from '../../../shared/tavro-tools/image-studio-contract'
import { getAntigravityAccountService } from '../../antigravity/native-account-host'
import type { ImageRunResult } from './codex-image-run'
import { studioImageMime } from './studio-image'

export const ANTIGRAVITY_ACCOUNT_PREFIX = 'antigravity:'

export function isAntigravityStudioAccountId(id: string): boolean {
  return id.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX)
}

export async function listAntigravityStudioAccounts(): Promise<ImageStudioAccount[]> {
  try {
    const service = await getAntigravityAccountService({ runtime: 'host' })
    const state = await service.listAccounts()
    return state.accounts.map((account) => ({
      id: `${ANTIGRAVITY_ACCOUNT_PREFIX}${account.id}`,
      name: account.email || account.id,
      provider: 'antigravity',
      source: 'managed',
      plan: 'Antigravity',
      ready: true
    }))
  } catch {
    return []
  }
}

function resolveAgyBinary(): string {
  const home = homedir()
  const ext = process.platform === 'win32' ? '.exe' : ''
  return join(home, '.local', 'bin', `agy${ext}`)
}

async function findGeneratedImageInDir(
  dir: string,
  ignoreNames: ReadonlySet<string>
): Promise<Extract<ImageRunResult, { state: 'completed' }> | null> {
  const entries = await readdir(dir)
  for (const name of entries) {
    if (ignoreNames.has(name) || !/\.(?:png|jpe?g|webp)$/i.test(name)) {
      continue
    }
    const bytes = await readFile(join(dir, name))
    try {
      const mime = studioImageMime(bytes)
      return { state: 'completed', mime, bytes }
    } catch {
      continue
    }
  }
  return null
}

export async function runAntigravityStudioImage(input: {
  accountId: string
  prompt: string
  model?: string
  aspectRatio?: StudioAspectRatio
  quality?: StudioImageQuality
  referenceImages?: readonly StudioReferenceImageInput[]
  signal: AbortSignal
}): Promise<ImageRunResult> {
  if (input.signal.aborted) {
    return { state: 'cancelled' }
  }
  const rawAccountId = input.accountId.slice(ANTIGRAVITY_ACCOUNT_PREFIX.length)
  try {
    const service = await getAntigravityAccountService({ runtime: 'host' })
    await service.selectAccount(rawAccountId)
  } catch (error) {
    return {
      state: 'failed',
      detail: `切换 Antigravity 账号失败：${error instanceof Error ? error.message : String(error)}`
    }
  }

  const workDir = await mkdtemp(join(tmpdir(), 'tavro-agy-image-'))
  const ignoreNames = new Set<string>()
  try {
    const refPaths: string[] = []
    for (const [idx, ref] of (input.referenceImages ?? []).entries()) {
      const ext = ref.mime === 'image/jpeg' ? 'jpg' : ref.mime === 'image/webp' ? 'webp' : 'png'
      const fileName = `ref-${idx + 1}.${ext}`
      ignoreNames.add(fileName)
      const fullPath = join(workDir, fileName)
      await writeFile(fullPath, Buffer.from(ref.dataBase64, 'base64'))
      refPaths.push(fullPath)
    }

    const outputPath = join(workDir, 'output.png')
    const ratioNote = input.aspectRatio ? ` Aspect ratio: ${input.aspectRatio}.` : ''
    const qualityNote = input.quality === 'hd' ? ' High resolution and fine detail.' : ''
    const refNote =
      refPaths.length > 0
        ? ` Use these reference images as visual input: ${refPaths.join(', ')}.`
        : ''
    const fullPrompt =
      `Generate one image matching the prompt below and save the final PNG image directly to "${outputPath}". ` +
      `Use your built-in image generation capability and write the file to "${outputPath}".${ratioNote}${qualityNote}${refNote}\n\nPrompt:\n${input.prompt}`

    const args = [
      '--dangerously-skip-permissions',
      ...(input.model ? ['--model', input.model] : []),
      '-p',
      fullPrompt
    ]

    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>(
      (resolve) => {
        const child = execFile(
          resolveAgyBinary(),
          args,
          { cwd: workDir, timeout: 4 * 60_000, maxBuffer: 8 * 1024 * 1024 },
          (error, stdout, stderr) => {
            resolve({
              code: error && typeof error.code === 'number' ? error.code : error ? 1 : 0,
              stdout: String(stdout ?? ''),
              stderr: String(stderr ?? '')
            })
          }
        )
        const onAbort = () => {
          child.kill('SIGTERM')
        }
        input.signal.addEventListener('abort', onAbort, { once: true })
        child.once('exit', () => input.signal.removeEventListener('abort', onAbort))
      }
    )

    if (input.signal.aborted) {
      return { state: 'cancelled' }
    }

    const generated = await findGeneratedImageInDir(workDir, ignoreNames)
    if (generated) {
      return generated
    }

    const combined = `${result.stderr}\n${result.stdout}`.toLowerCase()
    if (/quota|rate.?limit|429|exhausted|resource_exhausted/.test(combined)) {
      return { state: 'quota', detail: 'Antigravity 当前账号额度不足。' }
    }
    return {
      state: 'failed',
      detail:
        result.stderr.trim().slice(0, 240) ||
        'Antigravity 未生成图片文件，请确认所选账号和模型支持生图。'
    }
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
  }
}
