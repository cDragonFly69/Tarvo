// Resolves which proxy a Node request should use and applies NO_PROXY bypass rules.

import { BlockList, isIP, type BlockList as BlockListType } from 'node:net'
import type * as nodeHttp from 'node:http'
import { isProtectedAiDomain } from '../../shared/network/no-proxy-guard'

function firstProxyValue(...values: readonly (string | undefined)[]): string | undefined {
  return values.find((value) => value?.trim())?.trim()
}

export function proxyUrlForTarget(
  proxyEnv: nodeHttp.ProxyEnv,
  protocol: 'http:' | 'https:'
): string | undefined {
  return protocol === 'https:'
    ? firstProxyValue(proxyEnv.HTTPS_PROXY, proxyEnv.https_proxy)
    : firstProxyValue(proxyEnv.HTTP_PROXY, proxyEnv.http_proxy)
}

export function noProxyRules(proxyEnv: nodeHttp.ProxyEnv): string {
  return firstProxyValue(proxyEnv.NO_PROXY, proxyEnv.no_proxy) ?? ''
}

function stripBrackets(value: string): string {
  return value.replace(/^\[|\]$/g, '').toLowerCase()
}

function splitHostPort(value: string): { host: string; port: number | null } {
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(value)
  if (bracketed) {
    return { host: bracketed[1]!, port: bracketed[2] ? Number(bracketed[2]) : null }
  }
  const hostPort = /^([^:]+):(\d+)$/.exec(value)
  if (hostPort) {
    return { host: hostPort[1]!, port: Number(hostPort[2]) }
  }
  return { host: value, port: null }
}

function wildcardPattern(value: string): RegExp {
  const escaped = value.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')
  return new RegExp(`^${escaped}$`)
}

function cidrRule(value: string): { blockList: BlockListType; host: string; family: 4 | 6 } | null {
  const cidr = /^\[?([0-9a-f.:]+)\]?\/(\d{1,3})$/.exec(value)
  if (!cidr) {
    return null
  }
  const family = isIP(cidr[1]!)
  if (family !== 4 && family !== 6) {
    return null
  }
  try {
    const blockList = new BlockList()
    blockList.addSubnet(cidr[1]!, Number(cidr[2]), family === 6 ? 'ipv6' : 'ipv4')
    return { blockList, host: cidr[1]!, family }
  } catch {
    return null
  }
}

export function hostBypassesNoProxy(host: string, port: number, rawRules: string): boolean {
  if (!rawRules.trim() || isProtectedAiDomain(host)) {
    return false
  }
  const name = stripBrackets(host)
  const family = isIP(name)
  for (const rawEntry of rawRules.split(/[;,\n]/)) {
    const cleaned = rawEntry
      .trim()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
      .toLowerCase()
    if (!cleaned) {
      continue
    }
    if (cleaned === '*') {
      return true
    }
    if (cleaned === '<local>' && !family && !name.includes('.')) {
      return true
    }
    const cidr = cidrRule(cleaned)
    if (cidr) {
      if (family && cidr.blockList.check(name, family === 6 ? 'ipv6' : 'ipv4')) {
        return true
      }
      continue
    }
    const { host: ruleHost, port: rulePort } = splitHostPort(cleaned)
    if (!ruleHost || (rulePort !== null && rulePort !== port)) {
      continue
    }
    const hostToMatch = stripBrackets(ruleHost)
    if (hostToMatch.includes('*')) {
      if (wildcardPattern(hostToMatch).test(name)) {
        return true
      }
      continue
    }
    if (isIP(hostToMatch)) {
      if (name === hostToMatch) {
        return true
      }
      continue
    }
    const domain = hostToMatch.replace(/^\./, '')
    if (name === domain || name.endsWith(`.${domain}`)) {
      return true
    }
  }
  return false
}
