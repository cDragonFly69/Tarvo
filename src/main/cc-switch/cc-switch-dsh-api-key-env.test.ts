import { expect, test } from 'vitest'
import { parseDshSettings } from './cc-switch-dsh-settings'
import { isSafeDshApiKeyEnv } from './cc-switch-dsh-api-key-env'
import { dshCcSwitchLaunchEnv } from '../dsh/dsh-cc-switch-launch-env'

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
