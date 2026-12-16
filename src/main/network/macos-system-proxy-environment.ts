import { isIP } from 'node:net'
import { runProcess } from '@tavro/process-host'

export type MacosSystemProxyEnvironment =
  | { kind: 'environment'; env: Readonly<Record<string, string>>; omittedBypassRules: number }
  | { kind: 'none' }
  | { kind: 'unsupported'; reason: 'pac' | 'scoped' | 'socks' | 'invalid' }
  | { kind: 'unavailable'; reason: 'read-failed' }

let pending: Promise<MacosSystemProxyEnvironment> | null = null

/** Read on the execution host; a remote launch never inherits the desktop's system policy. */
export function readMacosSystemProxyEnvironment(): Promise<MacosSystemProxyEnvironment> {
  if (process.platform !== 'darwin') {
    return Promise.resolve({ kind: 'none' })
  }
  return (pending ??= readSystemProxy().finally(() => {
    pending = null
  }))
}

async function readSystemProxy(): Promise<MacosSystemProxyEnvironment> {
  try {
    const result = await runProcess({
      program: '/usr/sbin/scutil',
      args: ['--proxy'],
      timeoutMs: 3000,
      maxOutputBytes: 64 * 1024
    })
    if (result.code !== 0 || result.signal || result.timedOut || result.outputTruncated) {
      return { kind: 'unavailable', reason: 'read-failed' }
    }
    return parseMacosSystemProxyEnvironment(result.stdout)
  } catch {
    return { kind: 'unavailable', reason: 'read-failed' }
  }
}

export function parseMacosSystemProxyEnvironment(output: string): MacosSystemProxyEnvironment {
  const invalid = { kind: 'unsupported', reason: 'invalid' } as const
  const fields = new Map<string, string>()
  const exceptions: string[] = []
  let depth = 0
  let inExceptions = false
  let opened = false
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) {
      continue
    }
    if (!opened) {
      if (trimmed !== '<dictionary> {') {
        return invalid
      }
      opened = true
      depth = 1
      continue
    }
    if (trimmed === '}') {
      if (--depth < 0) {
        return invalid
      }
      if (depth === 1) {
        inExceptions = false
      }
      continue
    }
    if (depth === 0) {
      return invalid
    }
    const entry = /^\s+([^ ]+) : (.*)$/.exec(line)
    if (!entry) {
      return invalid
    }
    const [, key, value] = entry
    if (depth === 1) {
      if (fields.has(key)) {
        return invalid
      }
      fields.set(key, value)
      inExceptions = key === 'ExceptionsList' && value === '<array> {'
    } else if (depth === 2 && inExceptions) {
      if (!/^\d+$/.test(key)) {
        return invalid
      }
      exceptions.push(value)
    }
    if (value === '<dictionary> {' || value === '<array> {') {
      depth++
    }
  }
  if (!opened || depth !== 0) {
    return invalid
  }
  for (const [key, value] of fields) {
    if ((key.endsWith('Enable') || key === 'ExcludeSimpleHostnames') && !/^[01]$/.test(value)) {
      return invalid
    }
  }
  if (
    fields.get('ProxyAutoConfigEnable') === '1' ||
    fields.get('ProxyAutoDiscoveryEnable') === '1'
  ) {
    return { kind: 'unsupported', reason: 'pac' }
  }
  if (fields.has('__SCOPED__') || fields.has('__SUPPLEMENTAL__')) {
    return { kind: 'unsupported', reason: 'scoped' }
  }
  if (fields.has('ExceptionsList') && fields.get('ExceptionsList') !== '<array> {') {
    return invalid
  }
  const authority = (key: string): string | null => {
    const host = fields.get(`${key}Proxy`)
    const port = fields.get(`${key}Port`)
    if (!host || !port || !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
      return null
    }
    if (!isIP(host) && !/^[A-Za-z0-9.-]+$/.test(host)) {
      return null
    }
    return `${isIP(host) === 6 ? `[${host}]` : host}:${port}`
  }
  const env: Record<string, string> = {}
  for (const key of ['HTTP', 'HTTPS']) {
    if (fields.get(`${key}Enable`) !== '1') {
      continue
    }
    const target = authority(key)
    if (!target) {
      return invalid
    }
    env[`${key}_PROXY`] = `http://${target}`
    env[`${key.toLowerCase()}_proxy`] = env[`${key}_PROXY`]
  }
  if (fields.get('SOCKSEnable') === '1') {
    const hasHttp = Boolean(env.HTTP_PROXY)
    const hasHttps = Boolean(env.HTTPS_PROXY)
    if (!hasHttp && !hasHttps) {
      const target = authority('SOCKS')
      if (!target) {
        return invalid
      }
      env.ALL_PROXY = `socks5://${target}`
      env.all_proxy = env.ALL_PROXY
    } else if (!hasHttp || !hasHttps) {
      return { kind: 'unsupported', reason: 'socks' }
    }
  }
  if (!Object.keys(env).length) {
    return { kind: 'none' }
  }
  const bypass: string[] = []
  let omittedBypassRules = fields.get('ExcludeSimpleHostnames') === '1' ? 1 : 0
  for (const entry of exceptions) {
    // Go already excludes localhost; adding it would also bypass arbitrary subdomains.
    if (entry.toLowerCase() === 'localhost') {
      continue
    }
    if (isIP(entry)) {
      bypass.push(entry)
    } else if (/^\*\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*$/.test(entry)) {
      bypass.push(entry.slice(1))
    } else {
      // Omit unrepresentable exclusions: these targets use the proxy instead of widening direct access.
      omittedBypassRules++
    }
  }
  env.NO_PROXY = bypass.join(',')
  env.no_proxy = env.NO_PROXY
  return { kind: 'environment', env, omittedBypassRules }
}
