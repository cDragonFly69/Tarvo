import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { access, readdir, readFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const SAFE_PNG_DATA_URL_PREFIX = 'data:image/png;base64,'
const SIPS_TIMEOUT_MS = 1_500

function sanitizePngDataUrl(value: unknown): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return trimmed.startsWith(SAFE_PNG_DATA_URL_PREFIX) &&
    trimmed.length > SAFE_PNG_DATA_URL_PREFIX.length
    ? trimmed
    : undefined
}

async function exists(filePath: string): Promise<boolean> {
  return access(filePath)
    .then(() => true)
    .catch(() => false)
}

async function readPlistIconFileName(appBundlePath: string): Promise<string | undefined> {
  const plistPath = path.posix.join(appBundlePath, 'Contents', 'Info.plist')
  const raw = await readFile(plistPath, 'utf8').catch(() => '')
  if (raw) {
    const match =
      /<key>CFBundleIconFile<\/key>\s*<string>([^<]+)<\/string>/.exec(raw) ??
      /<key>CFBundleIconName<\/key>\s*<string>([^<]+)<\/string>/.exec(raw)
    if (match?.[1]?.trim()) {
      return match[1].trim()
    }
  }
  for (const key of ['CFBundleIconFile', 'CFBundleIconName']) {
    const out = await execFileAsync('/usr/bin/plutil', ['-extract', key, 'raw', plistPath], {
      timeout: SIPS_TIMEOUT_MS
    })
      .then((res) => res.stdout.trim())
      .catch(() => '')
    if (out) {
      return out
    }
  }
  return undefined
}

async function findBundleIcnsPath(appBundlePath: string): Promise<string | null> {
  const resourcesDir = path.posix.join(appBundlePath, 'Contents', 'Resources')
  const iconName = await readPlistIconFileName(appBundlePath)
  const candidates: string[] = []
  if (iconName) {
    candidates.push(iconName.endsWith('.icns') ? iconName : `${iconName}.icns`)
  }
  const appBase = path.posix.basename(appBundlePath).replace(/\.app$/i, '')
  candidates.push('AppIcon.icns', 'icon.icns', `${appBase}.icns`)

  for (const name of candidates) {
    const full = path.posix.join(resourcesDir, name)
    if (await exists(full)) {
      return full
    }
  }

  const files = await readdir(resourcesDir).catch(() => [])
  const firstIcns = files.find((file) => file.toLowerCase().endsWith('.icns'))
  return firstIcns ? path.posix.join(resourcesDir, firstIcns) : null
}

async function convertIcnsToPngDataUrl(icnsPath: string): Promise<string | undefined> {
  const tmpPng = path.join(tmpdir(), `tavro-proxy-icon-${randomUUID()}.png`)
  try {
    await execFileAsync(
      '/usr/bin/sips',
      ['-s', 'format', 'png', '-z', '64', '64', icnsPath, '--out', tmpPng],
      { timeout: SIPS_TIMEOUT_MS }
    )
    const buffer = await readFile(tmpPng)
    if (buffer.length === 0) {
      return undefined
    }
    return sanitizePngDataUrl(`${SAFE_PNG_DATA_URL_PREFIX}${buffer.toString('base64')}`)
  } catch {
    return undefined
  } finally {
    await unlink(tmpPng).catch(() => {})
  }
}

export async function extractMacAppIconDataUrl(appBundlePath: string): Promise<string | undefined> {
  const icnsPath = await findBundleIcnsPath(appBundlePath)
  if (icnsPath) {
    const fromIcns = await convertIcnsToPngDataUrl(icnsPath)
    if (fromIcns) {
      return fromIcns
    }
  }
  try {
    const { app } = await import('electron')
    if (!app || typeof app.getFileIcon !== 'function') {
      return undefined
    }
    const image = await app.getFileIcon(appBundlePath, { size: 'normal' })
    return sanitizePngDataUrl(image?.toDataURL?.())
  } catch {
    return undefined
  }
}
