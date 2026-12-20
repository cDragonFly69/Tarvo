import { runProcess } from '@tavro/process-host'
import { access, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'

const CONVERT_TIMEOUT_MS = 45_000
const MAX_PDF_BYTES = 50 * 1024 * 1024
const ALLOWED_OFFICE_EXTENSIONS = new Set(['.ppt', '.pptx'])

export type OfficePdfConvertResult =
  | { ok: true; base64: string }
  | { ok: false; reason: 'no-converter' | 'unsupported' | 'too-large' | 'failed'; message: string }

type CachedConversion = {
  mtimeMs: number
  size: number
  base64: string
}

const conversionCache = new Map<string, CachedConversion>()
let cachedSofficePath: string | null | undefined

async function isExecutable(filePath: string): Promise<boolean> {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

async function execFileAsync(
  command: string,
  args: string[],
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  const result = await runProcess({
    program: command,
    args,
    timeoutMs,
    maxOutputBytes: 1024 * 1024
  })
  if (result.timedOut || result.code !== 0 || result.signal) {
    throw new Error(
      result.stderr || (result.timedOut ? 'Office conversion timed out' : 'Office command failed')
    )
  }
  return result
}

async function resolveSofficeBinary(): Promise<string | null> {
  if (cachedSofficePath !== undefined) {
    return cachedSofficePath
  }
  const candidates =
    process.platform === 'darwin'
      ? [
          '/Applications/LibreOffice.app/Contents/MacOS/soffice',
          '/opt/homebrew/bin/soffice',
          '/usr/local/bin/soffice',
          'soffice',
          'libreoffice'
        ]
      : process.platform === 'win32'
        ? [
            'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
            'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
            'soffice.exe',
            'soffice'
          ]
        : ['/usr/bin/soffice', '/usr/bin/libreoffice', 'soffice', 'libreoffice']

  for (const candidate of candidates) {
    if (candidate.includes('/') || candidate.includes('\\')) {
      if (await isExecutable(candidate)) {
        cachedSofficePath = candidate
        return candidate
      }
      continue
    }
    try {
      const lookup = process.platform === 'win32' ? 'where' : 'which'
      const { stdout } = await execFileAsync(lookup, [candidate], 3_000)
      const resolved = stdout.trim().split(/\r?\n/)[0]?.trim()
      if (resolved) {
        cachedSofficePath = resolved
        return resolved
      }
    } catch {
      // Try next candidate
    }
  }
  cachedSofficePath = null
  return null
}

export async function hasOfficePdfConverter(): Promise<boolean> {
  return (await resolveSofficeBinary()) !== null
}

export async function convertOfficeFileToPdf(filePath: string): Promise<OfficePdfConvertResult> {
  const ext = extname(filePath).toLowerCase()
  if (!ALLOWED_OFFICE_EXTENSIONS.has(ext)) {
    return { ok: false, reason: 'unsupported', message: `Unsupported file type: ${ext}` }
  }
  const soffice = await resolveSofficeBinary()
  if (!soffice) {
    return {
      ok: false,
      reason: 'no-converter',
      message: 'LibreOffice (soffice) is not installed on this computer.'
    }
  }
  let fileStat: Awaited<ReturnType<typeof stat>>
  try {
    fileStat = await stat(filePath)
  } catch (error) {
    return {
      ok: false,
      reason: 'failed',
      message: error instanceof Error ? error.message : String(error)
    }
  }
  const cached = conversionCache.get(filePath)
  if (cached && cached.mtimeMs === fileStat.mtimeMs && cached.size === fileStat.size) {
    return { ok: true, base64: cached.base64 }
  }

  const outDir = await mkdtemp(join(tmpdir(), 'tavro-office-pdf-'))
  try {
    await execFileAsync(
      soffice,
      ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', outDir, filePath],
      CONVERT_TIMEOUT_MS
    )
    const stem = basename(filePath, extname(filePath))
    const pdfPath = join(outDir, `${stem}.pdf`)
    const pdfStat = await stat(pdfPath)
    if (pdfStat.size > MAX_PDF_BYTES) {
      return {
        ok: false,
        reason: 'too-large',
        message: 'Converted PDF exceeds the 50 MB preview limit.'
      }
    }
    const buffer = await readFile(pdfPath)
    const base64 = buffer.toString('base64')
    if (conversionCache.size >= 8) {
      const oldestKey = conversionCache.keys().next().value
      if (oldestKey) {
        conversionCache.delete(oldestKey)
      }
    }
    conversionCache.set(filePath, { mtimeMs: fileStat.mtimeMs, size: fileStat.size, base64 })
    return { ok: true, base64 }
  } catch (error) {
    return {
      ok: false,
      reason: 'failed',
      message: error instanceof Error ? error.message : String(error)
    }
  } finally {
    await rm(outDir, { recursive: true, force: true }).catch(() => {})
  }
}
