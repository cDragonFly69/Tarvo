import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const localesDir = join(process.cwd(), 'src/renderer/src/i18n/locales')
const runtimeRequiredPath = join(process.cwd(), 'src/renderer/src/i18n/en-runtime-required.json')

type Catalog = Record<string, unknown>

function flatten(value: unknown, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {}
  if (value === null || typeof value !== 'object') {
    return result
  }
  for (const [key, child] of Object.entries(value as Catalog)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof child === 'string') {
      result[path] = child
    } else if (child && typeof child === 'object') {
      Object.assign(result, flatten(child, path))
    }
  }
  return result
}

function placeholders(value: string): string {
  return [...value.matchAll(/\{\{[^}]+\}\}/g)]
    .map((match) => match[0])
    .sort()
    .join('|')
}

function readAgentProxyForm(fileName: string): Record<string, string> {
  const catalog = JSON.parse(readFileSync(join(localesDir, fileName), 'utf8')) as Catalog
  const settings = catalog.settings as Catalog | undefined
  const agentProxy = settings?.agentProxy as Catalog | undefined
  return flatten(agentProxy?.form)
}

describe('structured proxy UI localization', () => {
  const enForm = readAgentProxyForm('en.json')

  it('ships every structured proxy form key in all 11 locales with matching placeholders', () => {
    expect(Object.keys(enForm).length).toBeGreaterThan(30)
    const locales = readdirSync(localesDir)
      .filter((name) => name.endsWith('.json') && name !== 'en.json')
      .sort()
    expect(locales).toHaveLength(10)
    for (const fileName of locales) {
      const form = readAgentProxyForm(fileName)
      for (const [path, enValue] of Object.entries(enForm)) {
        expect(form[path], `${fileName} ${path}`).toBeTypeOf('string')
        expect(placeholders(form[path]!), `${fileName} ${path}`).toBe(placeholders(enValue))
      }
    }
  })

  it('keeps the requested Chinese labels for the SwitchyOmega-style table', () => {
    const zhForm = readAgentProxyForm('zh.json')
    expect(zhForm['columns.urlProtocol']).toBe('网址协议')
    expect(zhForm['columns.proxyProtocol']).toBe('代理协议')
    expect(zhForm['columns.proxyServer']).toBe('代理服务器')
    expect(zhForm['columns.proxyPort']).toBe('代理端口')
    expect(zhForm['defaultRow']).toBe('(默认)')
    expect(zhForm['advanced.toggle']).toBe('显示高级设置')
    expect(zhForm['advanced.remoteDns']).toBe('通过 SOCKS 代理远程解析 DNS')
    expect(zhForm['bypass.title']).toBe('不代理的地址列表')
    expect(zhForm['bypass.subtitle']).toBe(
      '不经过代理连接的主机列表：（每行一个主机，支持通配符匹配规则）'
    )
  })

  it('includes the structured proxy copy in the runtime-required English catalog', () => {
    const runtimeCatalog = JSON.parse(readFileSync(runtimeRequiredPath, 'utf8')) as Catalog
    const runtimeKeys = flatten((runtimeCatalog.settings as Catalog)?.agentProxy)
    for (const [path, enValue] of Object.entries(enForm)) {
      expect(runtimeKeys[`form.${path}`], path).toBe(enValue)
    }
  })
})
