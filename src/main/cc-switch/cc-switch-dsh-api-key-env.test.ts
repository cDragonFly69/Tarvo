import { readFile } from 'node:fs/promises'
import { expect, test, vi } from 'vitest'
import { parseDshSettings } from './cc-switch-dsh-settings'
import { isSafeDshApiKeyEnv } from './cc-switch-dsh-api-key-env'
import { ccSwitchResolvedProviderSchema } from './cc-switch-reader-result'
import {
  dshCcSwitchLaunchEnv,
  TAVRO_DSH_CC_SWITCH_API_KEY_ENV
} from '../dsh/dsh-cc-switch-launch-env'
import { writeDshCcSwitchProviderPatch } from '../dsh/dsh-acp-patches'
import { prepareAcpStructuredLaunch } from '../acp/launch/acp-structured-launch-preparation'
import { prepareAcpShieldLaunch } from '../acp/session/acp-structured-acquire-shield'
import type { AcpStructuredLaunch } from '../acp/launch/acp-structured-launch-resolution'
import type { PreparedShieldLaunch } from '../security/shield/shield-session-launch'

const identity = 'a'.repeat(64)

function settings(apiKeyEnv: string): string {
  return JSON.stringify({
    api: 'openai-completions',
    displayName: 'NBapi',
    apiKeyEnv,
    options: { apiKey: 'fixture-dsh-secret-value' },
    models: {
      'deepseek-flash': {
        id: 'deepseek-flash',
        name: 'deepseek-flash',
        reasoningEfforts: { high: 'high' }
      }
    }
  })
}

test('rejects system environment names and accepts a custom DeepSeek key variable', () => {
  for (const name of [
    'PATH',
    'HOME',
    'DSH_HOME',
    'NODE_OPTIONS',
    'LD_PRELOAD',
    'DYLD_INSERT_LIBRARIES',
    'DYLD_LIBRARY_PATH',
    'LC_ALL'
  ]) {
    expect(isSafeDshApiKeyEnv(name)).toBe(false)
    expect(parseDshSettings('nb-ds', 'NBapi', settings(name)).ok).toBe(false)
  }
  expect(isSafeDshApiKeyEnv('NBAPI_API_KEY')).toBe(true)
  expect(isSafeDshApiKeyEnv('DEEPSEEK_API_KEY')).toBe(true)
  expect(isSafeDshApiKeyEnv('CC_SWITCH_DSH_NB_DS')).toBe(true)
  const parsed = parseDshSettings('nb-ds', 'NBapi', settings('NBAPI_API_KEY'))
  expect(parsed.ok).toBe(true)
  if (parsed.ok) {
    expect(parsed.configuration.apiKeyEnv).toBe('NBAPI_API_KEY')
  }
})

test('resolves a DeepSeek launch key off the main thread and refuses a reserved name', async () => {
  const binding = {
    route: { app: 'dsh' as const, providerId: 'nb', model: 'nb-ds/deepseek-flash' },
    endpointIdentity: identity
  }
  const launched = await dshCcSwitchLaunchEnv(binding, async () => ({
    authentication: 'api',
    app: 'dsh',
    providerId: 'nb',
    name: 'NBapi',
    baseURL: 'https://nbapi.example/v1',
    model: 'nb-ds/deepseek-flash',
    protocol: 'chat-completions',
    key: 'fixture-dsh-secret-value',
    bearer: true,
    identity,
    endpointIdentity: identity,
    reasoningLevels: ['high'],
    apiKeyEnv: 'NBAPI_API_KEY'
  }))
  expect(launched).toEqual({
    env: { NBAPI_API_KEY: 'fixture-dsh-secret-value' },
    apiKeyEnv: 'NBAPI_API_KEY'
  })
  await expect(
    dshCcSwitchLaunchEnv(binding, async () => ({
      authentication: 'api',
      app: 'dsh',
      providerId: 'nb',
      name: 'NBapi',
      baseURL: 'https://nbapi.example/v1',
      model: 'nb-ds/deepseek-flash',
      protocol: 'chat-completions',
      key: 'fixture-dsh-secret-value',
      bearer: true,
      identity,
      endpointIdentity: identity,
      reasoningLevels: [],
      apiKeyEnv: 'PATH'
    }))
  ).rejects.toThrow('usable key variable')
})

test('builds an ephemeral llm-pi-ai patch through the loopback bridge for anthropic-messages kernex and agentrouter', async () => {
  const bridgeEndpoint = vi.fn(async (provider: { dshSourceId?: string }) => ({
    baseURL: `http://127.0.0.1:43123/bridge/${provider.dshSourceId ?? 'route'}`,
    key: `bridge-token-${provider.dshSourceId ?? 'route'}`
  }))
  const binding = {
    route: { app: 'dsh' as const, providerId: 'kernex-id', model: 'kernex/deepseek-flash' },
    endpointIdentity: identity
  }
  const launched = await dshCcSwitchLaunchEnv(
    binding,
    async () => ({
      authentication: 'api',
      app: 'dsh',
      providerId: 'kernex-id',
      name: 'kernex',
      baseURL: 'http://192.168.0.103:9001',
      model: 'kernex/deepseek-flash',
      protocol: 'anthropic',
      key: 'fixture-kernex-secret',
      bearer: false,
      identity,
      endpointIdentity: identity,
      reasoningLevels: [],
      apiKeyEnv: 'CC_SWITCH_DSH_KERNEX',
      dshSourceId: 'kernex',
      dshBuiltinEndpoint: false,
      dshProviderPatchModels: [{ id: 'deepseek-flash', name: 'deepseek-flash' }]
    }),
    bridgeEndpoint
  )
  expect(bridgeEndpoint).toHaveBeenCalledTimes(1)
  expect(launched.usesLoopbackBridge).toBe(true)
  expect(launched.env).toEqual({
    CC_SWITCH_DSH_KERNEX: 'bridge-token-kernex',
    [TAVRO_DSH_CC_SWITCH_API_KEY_ENV]: 'bridge-token-kernex'
  })
  expect(launched.extraShieldEnvKeys).toEqual([
    'CC_SWITCH_DSH_KERNEX',
    TAVRO_DSH_CC_SWITCH_API_KEY_ENV
  ])
  expect(launched.providerPatch).toEqual([
    {
      id: 'llm-pi-ai',
      config: {
        providers: {
          kernex: {
            api: 'anthropic-messages',
            displayName: 'kernex',
            baseURL: 'http://127.0.0.1:43123/bridge/kernex',
            apiKeyEnv: TAVRO_DSH_CC_SWITCH_API_KEY_ENV,
            models: [{ id: 'deepseek-flash', name: 'deepseek-flash' }]
          }
        }
      }
    }
  ])

  const parsedAgentRouter = parseDshSettings(
    'agentrouter',
    'agentrouter',
    JSON.stringify({
      api: 'anthropic-messages',
      displayName: 'agentrouter',
      baseURL: 'https://agentrouter.org/v1',
      apiKeyEnv: 'CC_SWITCH_DSH_AGENTROUTER',
      options: {
        baseURL: 'https://agentrouter.org/v1',
        apiKey: 'fixture-agentrouter-secret',
        headers: {}
      },
      models: {
        'deepseek-v4.1-flash': {
          id: 'deepseek-v4.1-flash',
          name: 'deepseek-v4.1-flash'
        }
      }
    })
  )
  expect(parsedAgentRouter.ok).toBe(true)
  if (parsedAgentRouter.ok) {
    expect(parsedAgentRouter.configuration.baseURL).toBe('https://agentrouter.org')
    expect(parsedAgentRouter.configuration.protocol).toBe('anthropic')
    const arBinding = {
      route: {
        app: 'dsh' as const,
        providerId: 'agentrouter-id',
        model: 'agentrouter/deepseek-v4.1-flash'
      },
      endpointIdentity: identity
    }
    const arLaunch = await dshCcSwitchLaunchEnv(
      arBinding,
      async () => ({
        authentication: 'api',
        app: 'dsh',
        providerId: 'agentrouter-id',
        name: parsedAgentRouter.name,
        baseURL: parsedAgentRouter.configuration.baseURL,
        model: 'agentrouter/deepseek-v4.1-flash',
        protocol: parsedAgentRouter.configuration.protocol,
        key: parsedAgentRouter.configuration.key,
        bearer: parsedAgentRouter.configuration.bearer,
        identity,
        endpointIdentity: identity,
        reasoningLevels: [],
        apiKeyEnv: parsedAgentRouter.configuration.apiKeyEnv,
        dshSourceId: 'agentrouter',
        dshBuiltinEndpoint: parsedAgentRouter.configuration.builtinEndpoint,
        dshProviderPatchModels: parsedAgentRouter.patchModels
      }),
      bridgeEndpoint
    )
    expect(arLaunch.usesLoopbackBridge).toBe(true)
    expect(arLaunch.env[TAVRO_DSH_CC_SWITCH_API_KEY_ENV]).toBe('bridge-token-agentrouter')
    expect(arLaunch.env[TAVRO_DSH_CC_SWITCH_API_KEY_ENV]).not.toContain(
      'fixture-agentrouter-secret'
    )
    expect(arLaunch.providerPatch?.[0]?.config.providers.agentrouter).toMatchObject({
      api: 'anthropic-messages',
      baseURL: 'http://127.0.0.1:43123/bridge/agentrouter',
      apiKeyEnv: TAVRO_DSH_CC_SWITCH_API_KEY_ENV
    })
  }
})

test('prepareAcpShieldLaunch allows TAVRO_DSH_CC_SWITCH_API_KEY for dsh while rejecting arbitrary TAVRO_* user env names', async () => {
  expect(isSafeDshApiKeyEnv(TAVRO_DSH_CC_SWITCH_API_KEY_ENV)).toBe(false)
  expect(isSafeDshApiKeyEnv('TAVRO_CUSTOM_API_KEY')).toBe(false)
  expect(parseDshSettings('nb-ds', 'NBapi', settings('TAVRO_CUSTOM_API_KEY')).ok).toBe(false)
  expect(parseDshSettings('nb-ds', 'NBapi', settings(TAVRO_DSH_CC_SWITCH_API_KEY_ENV)).ok).toBe(
    false
  )

  const stubShield: PreparedShieldLaunch = {
    enabled: true,
    container: false,
    envOverlay: {},
    mapPath: (p) => p,
    run: (fn) => fn(),
    dispose: async () => undefined
  }
  const prepareLaunch = vi.fn(async () => stubShield)
  const dshLaunch = {
    spec: { agent: 'dsh' },
    cwd: '/tmp/workspace',
    shieldExtraEnvKeys: [
      'CC_SWITCH_DSH_KERNEX',
      TAVRO_DSH_CC_SWITCH_API_KEY_ENV,
      'TAVRO_USER_API_KEY',
      'NODE_OPTIONS'
    ]
  } as unknown as AcpStructuredLaunch

  await prepareAcpShieldLaunch(dshLaunch, { env: {} }, prepareLaunch)
  expect(prepareLaunch).toHaveBeenCalledWith(
    expect.objectContaining({
      agent: 'dsh',
      extraAllowedEnvKeys: ['CC_SWITCH_DSH_KERNEX', TAVRO_DSH_CC_SWITCH_API_KEY_ENV]
    })
  )

  prepareLaunch.mockClear()
  const otherLaunch = {
    spec: { agent: 'claude' },
    cwd: '/tmp/workspace',
    shieldExtraEnvKeys: [TAVRO_DSH_CC_SWITCH_API_KEY_ENV, 'TAVRO_USER_API_KEY']
  } as unknown as AcpStructuredLaunch

  await prepareAcpShieldLaunch(otherLaunch, { env: {} }, prepareLaunch)
  expect(prepareLaunch).toHaveBeenCalledWith(
    expect.not.objectContaining({
      extraAllowedEnvKeys: expect.anything()
    })
  )
})

test('ccSwitchResolvedProviderSchema accepts dsh launch metadata and prepares ephemeral --patch without unrecognized_keys', async () => {
  const providerId = `ccs-${'9'.repeat(64)}`
  const rawResolved = {
    authentication: 'api' as const,
    app: 'dsh' as const,
    providerId,
    name: 'kernex',
    baseURL: 'http://192.168.0.103:9001',
    model: 'kernex/deepseek-flash',
    protocol: 'anthropic' as const,
    key: 'fixture-kernex-secret',
    bearer: false,
    identity,
    endpointIdentity: identity,
    reasoningLevels: ['low', 'high'],
    apiKeyEnv: 'CC_SWITCH_DSH_KERNEX',
    dshSourceId: 'kernex',
    dshBuiltinEndpoint: false,
    dshProviderPatchModels: [
      {
        id: 'deepseek-flash',
        name: 'deepseek-flash',
        contextWindow: 128000,
        maxTokens: 8192,
        input: ['text'],
        reasoningEfforts: { low: 'low', high: 'high', none: null }
      }
    ]
  }
  const parsed = ccSwitchResolvedProviderSchema.parse(rawResolved)
  expect(parsed).toEqual(rawResolved)
  expect(parsed.authentication).toBe('api')
  if (parsed.authentication !== 'api') {
    return
  }

  // Reject malformed dshSourceId / dshProviderPatchModels while preserving strict key validation.
  expect(() =>
    ccSwitchResolvedProviderSchema.parse({ ...rawResolved, dshSourceId: '../bad' })
  ).toThrow()
  expect(() =>
    ccSwitchResolvedProviderSchema.parse({
      ...rawResolved,
      dshProviderPatchModels: [{ id: 'kernex/deepseek-flash', name: 'deepseek-flash' }]
    })
  ).toThrow()
  expect(() =>
    ccSwitchResolvedProviderSchema.parse({ ...rawResolved, unexpectedField: true })
  ).toThrow(/unrecognized/i)

  const binding = {
    route: { app: 'dsh' as const, providerId, model: 'kernex/deepseek-flash' },
    endpointIdentity: identity
  }
  const launched = await dshCcSwitchLaunchEnv(
    binding,
    async () => parsed,
    async () => ({
      baseURL: 'http://127.0.0.1:43123/bridge/kernex',
      key: 'fixture-bridge-token'
    })
  )
  const dshPatch = await writeDshCcSwitchProviderPatch(launched.providerPatch)
  try {
    const prepared = await prepareAcpStructuredLaunch(
      {
        resolveLaunch: async () =>
          ({
            spec: { agent: 'dsh', command: 'dsh', account: {} },
            command: '/usr/local/bin/dsh',
            prefixArgs: [],
            args: ['--profile', 'acp', ...dshPatch.args],
            env: launched.env,
            fullAccess: false,
            release: dshPatch.release,
            resume: null
          }) as unknown as AcpStructuredLaunch
      },
      {
        identity: {
          sessionId: 'dsh-test-session',
          workspaceId: 'wt-1',
          hostId: 'local',
          agent: 'dsh',
          providerHandle: null
        },
        spawnToken: 'spawn-1'
      },
      () => undefined
    )
    expect(prepared.args).toEqual(['--profile', 'acp', '--patch', dshPatch.args[1]])
    const patchContent = JSON.parse(await readFile(dshPatch.args[1]!, 'utf8')) as [
      {
        id: string
        config: {
          providers: Record<
            string,
            {
              api: string
              displayName: string
              baseURL: string
              apiKeyEnv: string
              models: { id: string; name: string; contextWindow?: number }[]
            }
          >
        }
      }
    ]
    expect(patchContent[0]?.id).toBe('llm-pi-ai')
    expect(patchContent[0]?.config.providers.kernex).toMatchObject({
      api: 'anthropic-messages',
      displayName: 'kernex',
      baseURL: 'http://127.0.0.1:43123/bridge/kernex',
      apiKeyEnv: TAVRO_DSH_CC_SWITCH_API_KEY_ENV,
      models: [
        {
          id: 'deepseek-flash',
          name: 'deepseek-flash',
          contextWindow: 128000,
          maxTokens: 8192,
          input: ['text'],
          reasoningEfforts: { low: 'low', high: 'high', none: null }
        }
      ]
    })
  } finally {
    await dshPatch.release?.()
  }
})

test('strips forbidden customHeaders in parseDshSettings and skips bridge for official api.anthropic.com', async () => {
  const parsed = parseDshSettings(
    'anthropic-official',
    'Anthropic Official',
    JSON.stringify({
      api: 'anthropic-messages',
      displayName: 'Anthropic Official',
      baseURL: 'https://api.anthropic.com/v1',
      apiKeyEnv: 'CC_SWITCH_DSH_ANTHROPIC_OFFICIAL',
      options: {
        apiKey: 'fixture-official-anthropic-key',
        headers: {
          Authorization: 'Bearer bad',
          'x-api-key': 'bad',
          'X-Goog-Api-Key': 'bad',
          'Content-Type': 'text/plain',
          Accept: 'text/plain',
          'X-Trace': 'keep-me'
        }
      },
      models: {
        'claude-sonnet-4': { id: 'claude-sonnet-4', name: 'Claude Sonnet 4' }
      }
    })
  )
  expect(parsed.ok).toBe(true)
  if (parsed.ok) {
    expect(parsed.configuration.customHeaders).toEqual({ 'X-Trace': 'keep-me' })
    const bridgeEndpoint = vi.fn(async () => ({
      baseURL: 'http://127.0.0.1:43123/bridge/should-not-run',
      key: 'unused'
    }))
    const launched = await dshCcSwitchLaunchEnv(
      {
        route: {
          app: 'dsh',
          providerId: 'official-id',
          model: 'anthropic-official/claude-sonnet-4'
        },
        endpointIdentity: identity
      },
      async () => ({
        authentication: 'api',
        app: 'dsh',
        providerId: 'official-id',
        name: parsed.name,
        baseURL: parsed.configuration.baseURL,
        model: 'anthropic-official/claude-sonnet-4',
        protocol: parsed.configuration.protocol,
        key: parsed.configuration.key,
        bearer: parsed.configuration.bearer,
        customHeaders: parsed.configuration.customHeaders,
        identity,
        endpointIdentity: identity,
        reasoningLevels: [],
        apiKeyEnv: parsed.configuration.apiKeyEnv,
        dshSourceId: 'anthropic-official',
        dshBuiltinEndpoint: parsed.configuration.builtinEndpoint,
        dshProviderPatchModels: parsed.patchModels
      }),
      bridgeEndpoint
    )
    expect(bridgeEndpoint).not.toHaveBeenCalled()
    expect(launched.usesLoopbackBridge).toBeUndefined()
    expect(launched.env[TAVRO_DSH_CC_SWITCH_API_KEY_ENV]).toBe('fixture-official-anthropic-key')
  }
})
