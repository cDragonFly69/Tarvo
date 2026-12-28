import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import {
  applySessionCcSwitchRoute,
  ccSwitchRunOptionsMatch,
  sameCcSwitchRouteSource,
  sessionCcSwitchSelection
} from './cc-switch-session-policy'
import {
  dshCcSwitchLaunchEnv,
  TAVRO_DSH_CC_SWITCH_API_KEY_ENV
} from '../dsh/dsh-cc-switch-launch-env'
import { writeDshCcSwitchProviderPatch } from '../dsh/dsh-acp-patches'

function baseDshRecord(): AgentSessionRecord {
  return {
    schemaVersion: 1,
    sessionId: 'dsh-existing-session-1',
    provider: 'dsh',
    worktreeId: 'wt-1',
    location: { executionHostId: 'local', wslDistro: null },
    accountHome: { variable: 'DSH_HOME', path: '/tmp/dsh-home' },
    providerHandleChain: [
      {
        linkId: 'dsh-1-native-1',
        handle: { transport: 'acp', agent: 'dsh', nativeId: 'dsh-native-history-1' },
        origin: 'created',
        mintedAtFence: 1,
        observedAt: 100
      }
    ],
    lease: {
      claimStatus: 'released',
      ownerProcess: null,
      runtimeFence: 1,
      unreconciled: false
    },
    options: { model: '["deepseek-official","deepseek-flash"]' },
    createdAt: 100,
    updatedAt: 100
  } as unknown as AgentSessionRecord
}

describe('dsh CC Switch provider switching on existing sessions', () => {
  const kernexBinding: CcSwitchRouteBinding = {
    route: {
      app: 'dsh',
      providerId: `ccs-${'22'.repeat(32)}`,
      model: 'kernex/deepseek-flash',
      effort: 'high'
    },
    endpointIdentity: 'a'.repeat(64)
  }
  const nbapiBinding: CcSwitchRouteBinding = {
    route: {
      app: 'dsh',
      providerId: `ccs-${'44'.repeat(32)}`,
      model: 'nb-ds/deepseek-flash',
      effort: 'medium'
    },
    endpointIdentity: 'b'.repeat(64)
  }

  it('switches client config -> kernex -> NBapi -> client config, requiring child restart and applying new --patch & key', async () => {
    const initial = baseDshRecord()
    expect(sessionCcSwitchSelection(initial, false).canChange).toBe(true)

    // Client config -> kernex forces child stop (sameCcSwitchRouteSource is false)
    expect(sameCcSwitchRouteSource(initial.ccSwitch, kernexBinding)).toBe(false)
    const onKernex = applySessionCcSwitchRoute(initial, kernexBinding, 200, undefined, true)
    expect(onKernex.ccSwitch).toEqual(kernexBinding)
    expect(onKernex.options).toEqual({ model: 'kernex/deepseek-flash', effort: 'high' })
    expect(onKernex.providerHandleChain).toEqual(initial.providerHandleChain)

    // Tuple form reported by dsh ACP matches the slash route model
    expect(
      ccSwitchRunOptionsMatch(kernexBinding.route, {
        model: '["kernex","deepseek-flash"]',
        effort: 'high'
      })
    ).toBe(true)

    // Launch env + ephemeral --patch route Anthropic kernex through loopback bridge & bridge token
    const kernexLaunch = await dshCcSwitchLaunchEnv(
      kernexBinding,
      async () => ({
        authentication: 'api',
        app: 'dsh',
        providerId: kernexBinding.route.providerId,
        name: 'kernex',
        model: 'kernex/deepseek-flash',
        identity: kernexBinding.endpointIdentity,
        endpointIdentity: kernexBinding.endpointIdentity,
        reasoningLevels: ['low', 'high'],
        baseURL: 'http://192.168.0.103:9001',
        protocol: 'anthropic',
        key: 'sk-kernex-secret',
        bearer: false,
        apiKeyEnv: 'CC_SWITCH_DSH_KERNEX',
        dshSourceId: 'kernex',
        dshProviderPatchModels: [{ id: 'deepseek-flash', name: 'deepseek-flash' }]
      }),
      async () => ({
        baseURL: 'http://127.0.0.1:43123/bridge/kernex',
        key: 'bridge-token-kernex'
      })
    )
    expect(kernexLaunch.usesLoopbackBridge).toBe(true)
    expect(kernexLaunch.env[TAVRO_DSH_CC_SWITCH_API_KEY_ENV]).toBe('bridge-token-kernex')
    const kernexPatch = await writeDshCcSwitchProviderPatch(kernexLaunch.providerPatch)
    try {
      expect(kernexPatch.args[0]).toBe('--patch')
      const content = JSON.parse(await readFile(kernexPatch.args[1]!, 'utf8')) as {
        config: { providers: Record<string, { baseURL: string; apiKeyEnv: string }> }
      }[]
      expect(content[0]?.config.providers.kernex?.baseURL).toBe(
        'http://127.0.0.1:43123/bridge/kernex'
      )
      expect(content[0]?.config.providers.kernex?.apiKeyEnv).toBe(TAVRO_DSH_CC_SWITCH_API_KEY_ENV)
    } finally {
      await kernexPatch.release?.()
    }

    // kernex -> NBapi forces child stop again and updates route + model
    expect(sameCcSwitchRouteSource(onKernex.ccSwitch, nbapiBinding)).toBe(false)
    const onNbapi = applySessionCcSwitchRoute(onKernex, nbapiBinding, 300, undefined, true)
    expect(onNbapi.ccSwitch).toEqual(nbapiBinding)
    expect(onNbapi.options).toEqual({ model: 'nb-ds/deepseek-flash', effort: 'medium' })

    // NBapi -> client config clears ccSwitch and removes stale NBapi model/effort
    expect(sameCcSwitchRouteSource(onNbapi.ccSwitch, null)).toBe(false)
    const backToClient = applySessionCcSwitchRoute(onNbapi, null, 400)
    expect(backToClient.ccSwitch).toBeUndefined()
    expect(backToClient.ccSwitchReset).toBe(true)
    expect(backToClient.options).toEqual({})
  })
})
