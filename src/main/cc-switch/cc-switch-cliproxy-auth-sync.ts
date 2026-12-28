// Syncs Tavro Antigravity OAuth credentials and config.yaml for the managed local CLIProxyAPI gateway.

import { createHash } from 'node:crypto'
import { chmod, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { CcSwitchApp } from '../../shared/cc-switch/cc-switch-types'
import { isRunnableCommandAsync } from '../../shared/shell/command-resolution/cli-fs-reads'

export type AntigravityGatewayCredential = {
  id: string
  email?: string
  accessToken: string
  refreshToken: string | null
}

export function antigravityGatewayPrefix(accountId: string): string {
  if (accountId === 'current') {
    return 'agy-current'
  }
  return `agy-${createHash('sha256').update(accountId).digest('hex').slice(0, 12)}`
}

export function antigravityGatewayIdentity(app: CcSwitchApp, accountId: string): string {
  return createHash('sha256')
    .update(JSON.stringify(['antigravity-cliproxy-gateway', app, accountId]))
    .digest('hex')
}

export async function findCliProxyApiBinary(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir()
): Promise<string | null> {
  const fromEnv = env.TAVRO_CLIPROXY_API_BIN?.trim()
  if (fromEnv && (await isRunnableCommandAsync(process.platform, fromEnv))) {
    return fromEnv
  }
  const binaryNames =
    process.platform === 'win32'
      ? ['cli-proxy-api.exe', 'cliproxyapi.exe']
      : ['cli-proxy-api', 'cliproxyapi']
  const localRepoBinary = join(home, 'codeproject', 'CLIProxyAPI', binaryNames[0]!)
  if (await isRunnableCommandAsync(process.platform, localRepoBinary)) {
    return localRepoBinary
  }
  const pathDirs = (env.PATH ?? '').split(delimiter).filter(Boolean)
  for (const dir of pathDirs) {
    for (const name of binaryNames) {
      const candidate = join(dir, name)
      if (await isRunnableCommandAsync(process.platform, candidate)) {
        return candidate
      }
    }
  }
  return null
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export async function syncAntigravityAuthFiles(
  authDir: string,
  credentials: readonly AntigravityGatewayCredential[],
  now: number = Date.now()
): Promise<Map<string, string>> {
  await mkdir(authDir, { recursive: true, mode: 0o700 })
  const prefixByAccountId = new Map<string, string>()
  const activeFiles = new Set<string>()
  for (const credential of credentials) {
    if (!credential.accessToken.trim()) {
      continue
    }
    const prefix = antigravityGatewayPrefix(credential.id)
    const fileName = `antigravity-${prefix}.json`
    const filePath = join(authDir, fileName)
    prefixByAccountId.set(credential.id, prefix)
    activeFiles.add(fileName)
    let existingProjectId: string | undefined
    let unchanged = false
    try {
      const parsed: unknown = JSON.parse(await readFile(filePath, 'utf8'))
      if (isJsonRecord(parsed)) {
        if (typeof parsed.project_id === 'string' && parsed.project_id.trim()) {
          existingProjectId = parsed.project_id.trim()
        }
        unchanged =
          parsed.type === 'antigravity' &&
          parsed.prefix === prefix &&
          parsed.email === (credential.email ?? '') &&
          parsed.access_token === credential.accessToken &&
          (parsed.refresh_token ?? null) === (credential.refreshToken ?? null)
      }
    } catch {
      // Missing or malformed file will be rewritten.
    }
    if (unchanged) {
      continue
    }
    const payload: Record<string, unknown> = {
      type: 'antigravity',
      email: credential.email ?? '',
      access_token: credential.accessToken,
      ...(credential.refreshToken ? { refresh_token: credential.refreshToken } : {}),
      ...(existingProjectId ? { project_id: existingProjectId } : {}),
      prefix,
      expires_in: 3600,
      timestamp: now,
      expired: new Date(now + 3600_000).toISOString()
    }
    await writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 })
    if (process.platform !== 'win32') {
      await chmod(filePath, 0o600).catch(() => undefined)
    }
  }
  const existing = await readdir(authDir).catch(() => [])
  for (const name of existing) {
    if (name.startsWith('antigravity-agy-') && name.endsWith('.json') && !activeFiles.has(name)) {
      await rm(join(authDir, name), { force: true }).catch(() => undefined)
    }
  }
  return prefixByAccountId
}

export function buildCliProxyGatewayConfigYaml(options: {
  port: number
  authDir: string
  apiKey: string
  proxyUrl?: string
}): string {
  const lines = [
    'host: "127.0.0.1"',
    `port: ${options.port}`,
    `auth-dir: ${JSON.stringify(options.authDir)}`,
    'api-keys:',
    `  - ${JSON.stringify(options.apiKey)}`,
    'debug: false'
  ]
  if (options.proxyUrl) {
    lines.push(`proxy-url: ${JSON.stringify(options.proxyUrl)}`)
  }
  return `${lines.join('\n')}\n`
}

export function withLoopbackNoProxy(env: Record<string, string>): Record<string, string> {
  const parts: string[] = []
  for (const raw of [env.NO_PROXY, env.no_proxy]) {
    for (const entry of (raw ?? '').split(/[;,\n]/)) {
      const trimmed = entry.trim()
      if (trimmed && !parts.includes(trimmed)) {
        parts.push(trimmed)
      }
    }
  }
  for (const host of ['127.0.0.1', 'localhost']) {
    if (!parts.includes(host)) {
      parts.push(host)
    }
  }
  const joined = parts.join(',')
  return { ...env, NO_PROXY: joined, no_proxy: joined }
}
