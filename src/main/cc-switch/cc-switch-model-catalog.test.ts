import { expect, it } from 'vitest'
import { fetchCcSwitchModelCatalog } from './cc-switch-model-catalog'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'

const provider: ResolvedCcSwitchProvider = {
  app: 'claude',
  providerId: `ccs-${'a'.repeat(64)}`,
  model: 'catalog',
  authentication: 'api',
  name: 'Test',
  baseURL: 'https://provider.invalid',
  protocol: 'anthropic',
  key: 'synthetic-private-key',
  bearer: true,
  identity: 'b'.repeat(64),
  endpointIdentity: 'c'.repeat(64),
  reasoningLevels: []
}

it('uses the source protocol and credential scheme independently of the selected client', async () => {
  const sources = [
    {
      app: 'codex' as const,
      protocol: 'anthropic' as const,
      baseURL: 'https://provider.invalid/anthropic',
      bearer: false,
      endpoint: 'https://provider.invalid/anthropic/v1/models',
      headers: { 'x-api-key': provider.key, 'anthropic-version': '2023-06-01' }
    },
    {
      app: 'claude' as const,
      protocol: 'responses' as const,
      baseURL: 'https://provider.invalid/v1',
      bearer: true,
      endpoint: 'https://provider.invalid/v1/models',
      headers: { Authorization: `Bearer ${provider.key}` }
    },
    {
      app: 'claude' as const,
      protocol: 'chat-completions' as const,
      baseURL: 'https://provider.invalid',
      bearer: true,
      endpoint: 'https://provider.invalid/v1/models',
      headers: { Authorization: `Bearer ${provider.key}` }
    }
  ]
  for (const { endpoint, headers, ...source } of sources) {
    const models = await fetchCcSwitchModelCatalog(
      { ...provider, ...source },
      async (url, init) => {
        expect(url).toBe(endpoint)
        expect(init?.headers).toEqual(headers)
        expect(init?.redirect).toBe('error')
        return Response.json({ data: [{ id: 'source-model' }] })
      }
    )
    expect(models).toEqual([{ id: 'source-model', label: 'source-model', reasoningLevels: [] }])
  }
})

it('parses paged Gemini catalogs without exposing secrets, claiming effort support or accepting malformed responses', async () => {
  const models = await fetchCcSwitchModelCatalog(provider, async (url) =>
    Response.json(
      new URL(url).searchParams.has('after_id')
        ? { data: [{ id: 'gemini-2.5-pro' }], has_more: false }
        : {
            data: [{ id: 'gemini-4-neon', display_name: 'Gemini Neon' }],
            has_more: true,
            last_id: 'gemini-4-neon'
          }
    )
  )
  expect(models).toEqual([
    { id: 'gemini-4-neon', label: 'Gemini Neon', reasoningLevels: [] },
    { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro', reasoningLevels: [] }
  ])
  for (const data of [
    { data: [{ id: 'https://wrong.invalid' }] },
    { data: [{ id: 'gemini', display_name: provider.key }] },
    { data: [], has_more: true, last_id: 'same-cursor' }
  ]) {
    await expect(
      fetchCcSwitchModelCatalog(provider, async () => Response.json(data))
    ).rejects.toThrow()
  }
  await expect(
    fetchCcSwitchModelCatalog(provider, async () => new Response(provider.key, { status: 403 }))
  ).rejects.toThrow('HTTP 403')
})

it('preserves the per-model reasoning levels a provider actually declares', async () => {
  const models = await fetchCcSwitchModelCatalog(provider, async () =>
    Response.json({
      data: [
        {
          id: 'gpt-6.2',
          effort: { supported_levels: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'] }
        },
        { id: 'claude-sonnet-5', effort: { supported_levels: ['low', 'high'] } },
        { id: 'deepseek-flash', effort: { supported_levels: ['low', 'high', 'max'] } },
        { id: 'no-effort', effort: { supported_levels: [] } },
        { id: 'unreported-effort' }
      ]
    })
  )

  expect(models).toEqual([
    {
      id: 'gpt-6.2',
      label: 'gpt-6.2',
      reasoningLevels: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']
    },
    { id: 'claude-sonnet-5', label: 'claude-sonnet-5', reasoningLevels: ['low', 'high'] },
    { id: 'deepseek-flash', label: 'deepseek-flash', reasoningLevels: ['low', 'high', 'max'] },
    { id: 'no-effort', label: 'no-effort', reasoningLevels: [], reasoningUnavailable: true },
    { id: 'unreported-effort', label: 'unreported-effort', reasoningLevels: [] }
  ])
  for (const levels of [
    ['low', 'low'],
    ['default'],
    ['low', 'contains a space'],
    Array.from({ length: 17 }, (_, index) => `level-${index}`)
  ]) {
    await expect(
      fetchCcSwitchModelCatalog(provider, async () =>
        Response.json({ data: [{ id: 'invalid-effort', effort: { supported_levels: levels } }] })
      )
    ).rejects.toThrow('invalid or oversized model catalog')
  }
  await expect(
    fetchCcSwitchModelCatalog(provider, async () =>
      Response.json({ data: [{ id: 'leaked', effort: { supported_levels: [provider.key] } }] })
    )
  ).rejects.toThrow('contains sensitive configuration data')
})

it('reads and scopes the official DeepSeek Anthropic catalog and uses only its verified fallback profile', async () => {
  const deepseek = {
    ...provider,
    app: 'codex' as const,
    baseURL: 'https://api.deepseek.com/anthropic',
    key: 'another-synthetic-private-key'
  }
  const requested: string[] = []
  const models = await fetchCcSwitchModelCatalog(deepseek, async (url) => {
    const path = new URL(url).pathname
    requested.push(path)
    if (path === '/anthropic/v1/models') {
      return new Response(null, { status: 404 })
    }
    return Response.json({
      data: [
        { id: 'deepseek-flash' },
        { id: 'deepseek-v4-pro', effort: { supported_levels: ['low'] } },
        { id: 'deepseek-custom' }
      ]
    })
  })

  expect(requested).toEqual(['/anthropic/v1/models', '/v1/models'])
  expect(models).toEqual([
    { id: 'deepseek-flash', label: 'deepseek-flash', reasoningLevels: ['low', 'high', 'max'] },
    { id: 'deepseek-v4-pro', label: 'deepseek-v4-pro', reasoningLevels: ['low'] },
    { id: 'deepseek-custom', label: 'deepseek-custom', reasoningLevels: [] }
  ])

  const proxy = { ...deepseek, baseURL: 'https://proxy.invalid/anthropic' }
  const proxyModels = await fetchCcSwitchModelCatalog(proxy, async (url) => {
    expect(new URL(url).pathname).toBe('/anthropic/v1/models')
    return Response.json({ data: [{ id: 'deepseek-flash' }] })
  })
  expect(proxyModels[0]).toEqual({
    id: 'deepseek-flash',
    label: 'deepseek-flash',
    reasoningLevels: []
  })

  const explicitlyUnsupported = await fetchCcSwitchModelCatalog(deepseek, async (url) => {
    if (new URL(url).pathname === '/anthropic/v1/models') {
      return new Response(null, { status: 404 })
    }
    return Response.json({
      data: [{ id: 'deepseek-flash', effort: { supported_levels: [] } }]
    })
  })
  expect(explicitlyUnsupported[0]).toEqual({
    id: 'deepseek-flash',
    label: 'deepseek-flash',
    reasoningLevels: [],
    reasoningUnavailable: true
  })

  const requests: string[] = []
  await expect(
    fetchCcSwitchModelCatalog(deepseek, async (url) => {
      requests.push(new URL(url).pathname)
      return new Response(null, { status: 401 })
    })
  ).rejects.toThrow('HTTP 401')
  expect(requests).toEqual(['/anthropic/v1/models'])
})
