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

describe('proxy CLI install localization', () => {
  const en = JSON.parse(readFileSync(join(localesDir, 'en.json'), 'utf8')) as Catalog
  const enKeys = flatten((en.settings as Catalog).agentProxy)

  it('ships every new CLI install key in all 11 locales with matching placeholders', () => {
    const locales = readdirSync(localesDir)
      .filter((name) => name.endsWith('.json') && name !== 'en.json')
      .sort()
    expect(locales).toHaveLength(10)
    for (const fileName of locales) {
      const catalog = JSON.parse(readFileSync(join(localesDir, fileName), 'utf8')) as Catalog
      const keys = flatten((catalog.settings as Catalog)?.agentProxy)
      for (const [path, enValue] of Object.entries(enKeys)) {
        if (!path.startsWith('cliInstall.')) {
          continue
        }
        expect(keys[path], `${fileName} ${path}`).toBeTypeOf('string')
        expect(placeholders(keys[path]!), `${fileName} ${path}`).toBe(placeholders(enValue))
      }
    }
  })

  it('includes the new English copy in the runtime-required catalog', () => {
    const runtimeCatalog = JSON.parse(readFileSync(runtimeRequiredPath, 'utf8')) as Catalog
    const runtimeKeys = flatten((runtimeCatalog.settings as Catalog)?.agentProxy)
    for (const path of Object.keys(enKeys)) {
      if (path.startsWith('cliInstall.')) {
        expect(runtimeKeys[path], path).toBe(enKeys[path])
      }
    }
  })
})
