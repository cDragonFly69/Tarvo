import { open } from 'node:fs/promises'
import { constants } from 'node:fs'
import { homedir, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { isClaudeRestrictedTimezone } from '../../../shared/muyu/environment-check/ai-restricted-regions'
import type { MuyuEnvironmentRoute } from '../../../shared/muyu/environment-check/environment-check-types'
import { completesHandshake } from './local-proxy-detect'

const CONFIG_LIMIT = 64 * 1024
const CONFLICT_LIMIT = 6
const SHELL_FILES = ['.zshrc', '.zprofile', '.bashrc', '.bash_profile']

async function configPrefix(file: string): Promise<string> {
  const handle = await open(
    join(homedir(), file),
    process.platform === 'win32' ? constants.O_RDONLY : constants.O_RDONLY | constants.O_NONBLOCK
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') {
      console.warn('Environment check cannot open', file, error.code)
    }
    return null
  })
  if (!handle) {
    return ''
  }
  try {
    if (!(await handle.stat()).isFile()) {
      return ''
    }
    const data = Buffer.alloc(CONFIG_LIMIT)
    const { bytesRead } = await handle.read(data, 0, data.length, 0)
    return data.toString('utf8', 0, bytesRead)
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : 'unknown'
    console.warn('Environment check cannot read', file, code)
    return ''
  } finally {
    await handle.close()
  }
}

function proxyEndpoint(url: string): string | null {
  try {
    const parsed = new URL(url)
    const hostname = parsed.hostname.toLowerCase()
    const host = hostname === 'localhost' || hostname === '[::1]' ? '127.0.0.1' : hostname
    return `${parsed.protocol}//${host}:${parsed.port}`
  } catch {
    return null
  }
}

export function conflictingVariables(text: string, routeProxyUrl?: string): string[] {
  const routeEndpoint = routeProxyUrl ? proxyEndpoint(routeProxyUrl) : null
  const conflicts = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const match =
      /^\s*(?:export\s+)?(HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY|TZ)\s*=\s*(.*)$/i.exec(line)
    if (!match) {
      continue
    }
    const name = match[1]!.toUpperCase()
    const value = match[2]!
      .split(' #')[0]!
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')
      .trim()
    if (!value || value.includes('$')) {
      continue
    }
    const conflict =
      name === 'TZ'
        ? isClaudeRestrictedTimezone(value)
        : name === 'NO_PROXY'
          ? value
              .split(',')
              .some((host) =>
                /^(?:\*|\.?(?:anthropic\.com|claude\.(?:ai|com)))$/i.test(host.trim())
              )
          : /^(?:https?|socks5h?):\/\//i.test(value) &&
            (routeEndpoint === null || proxyEndpoint(value) !== routeEndpoint)
    if (conflict) {
      conflicts.add(name)
    }
  }
  return [...conflicts]
}

export async function shellProxyConflicts(route?: MuyuEnvironmentRoute) {
  if (process.platform !== 'win32') {
    const files = await Promise.all(
      SHELL_FILES.map(async (file) =>
        conflictingVariables(await configPrefix(file), route?.proxyUrl).map(
          (name) => `~/${file} · ${name}`
        )
      )
    )
    return { shellDotfileConflicts: files.flat().slice(0, CONFLICT_LIMIT) }
  }
  if (route?.kind !== 'local-proxy' || !route.proxyUrl) {
    return {}
  }
  const host = Object.entries(networkInterfaces())
    .find(([name]) => /^vEthernet \(WSL/i.test(name))?.[1]
    ?.find((address) => address.family === 'IPv4')
  if (!host || /^\s*networkingMode\s*=\s*mirrored\b/im.test(await configPrefix('.wslconfig'))) {
    return {}
  }
  const port = Number(new URL(route.proxyUrl).port)
  return { wslProxyBridgeUnavailable: port > 0 && !(await completesHandshake(port, host.address)) }
}
