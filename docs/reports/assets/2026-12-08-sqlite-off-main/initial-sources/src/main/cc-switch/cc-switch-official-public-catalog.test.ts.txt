import { expect, test } from 'vitest'
import {
  fetchOfficialPublicModelCatalog,
  parseOfficialClaudeSdkModels
} from './cc-switch-official-public-catalog'
import { parseCcSwitchCodexModels } from './cc-switch-codex-models'

test('public catalogs parse official declarations without credentials, hidden models or deprecated entries', async () => {
  const declared = `export type Model =
    | 'claude-current'
    | 'claude-deprecated'
    | (string & {});`
  const deprecated = `export const DEPRECATED_MODELS: { readonly [key: string]: string } = {
    'claude-deprecated': 'January 1st, 2026',
  } as const;`
  expect(parseOfficialClaudeSdkModels(declared, deprecated)).toEqual([
    { id: 'claude-current', label: 'claude-current', reasoningLevels: [] }
  ])
  expect(() => parseOfficialClaudeSdkModels('<html>Not available</html>', deprecated)).toThrow()
  expect(() => parseOfficialClaudeSdkModels(declared, 'unavailable')).toThrow()
  expect(() =>
    parseOfficialClaudeSdkModels("export type Model = 'https://wrong.invalid';", deprecated)
  ).toThrow()
  expect(
    parseCcSwitchCodexModels({
      models: [
        { slug: 'hidden', display_name: 'Hidden', visibility: 'hide' },
        { slug: 'second', display_name: 'Second', visibility: 'list', priority: 2 },
        {
          slug: 'first',
          display_name: 'First',
          visibility: 'list',
          priority: 1,
          supported_reasoning_levels: [{ effort: 'high' }]
        }
      ]
    })
  ).toEqual([
    { id: 'first', label: 'First', reasoningLevels: ['high'] },
    { id: 'second', label: 'Second', reasoningLevels: [] }
  ])
  const result = await fetchOfficialPublicModelCatalog('anthropic', async (url, init) => {
    expect(new URL(url).origin).toBe('https://api.github.com')
    expect(
      new URL(url).pathname.startsWith('/repos/anthropics/anthropic-sdk-typescript/contents/')
    ).toBe(true)
    expect(init?.credentials).toBe('omit')
    expect(init?.redirect).toBe('error')
    expect(init?.cache).toBe('no-store')
    expect(new Headers(init?.headers).has('Authorization')).toBe(false)
    return new Response(url.endsWith('deprecated-models.ts') ? deprecated : declared)
  })
  expect(result[0]).toMatchObject({
    id: 'claude-current',
    catalogSource: {
      kind: 'official-public',
      url: 'https://api.github.com/repos/anthropics/anthropic-sdk-typescript/contents/src/resources/messages/messages.ts'
    }
  })
  await expect(
    fetchOfficialPublicModelCatalog(
      'openai',
      async () => new Response('private detail', { status: 403 })
    )
  ).rejects.toThrow('The official public model catalog returned HTTP 403.')
  await expect(
    fetchOfficialPublicModelCatalog('openai', async () => new Response('{"models":[]}'))
  ).rejects.toThrow('did not contain a valid model list')
})
