import { expect, it } from 'vitest'
import { structuredAgentSessionCreateParams } from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-create'
import { structuredAgentSessionPayloadFingerprint } from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import type { CcSwitchRoute } from '../../../../../../shared/cc-switch/cc-switch-types'
import { CreateIntentParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { structuredAgentSessionCreateIntentFingerprint } from './structured-agent-session-create-intent'
import { resolveStructuredAgentSessionCreateRoute } from './structured-agent-session-create-route'

const route = {
  app: 'codex' as const,
  providerId: `ccs-${'a'.repeat(64)}`,
  model: 'custom-model',
  effort: 'high'
}

const resolved = {
  agent: 'codex',
  location: {
    executionHostId: 'local' as const,
    wslDistro: null,
    workspaceId: 'workspace',
    workspaceKind: 'folder' as const
  }
}

function create(
  ccSwitchRoute?: CcSwitchRoute,
  options: Readonly<Record<string, string>> = { model: 'custom-model', effort: 'high' }
) {
  return structuredAgentSessionCreateParams({
    sessionId: 'model-route-chat',
    worktree: 'id:workspace',
    agent: 'codex',
    optionsMode: 'replace-model-selection',
    options,
    ...(ccSwitchRoute ? { ccSwitchRoute } : {}),
    randomUuid: () => '00000000-0000-0000-0000-000000000001',
    now: 1800000000000
  })
}

it('fingerprints the credential-free create route and rejects route or source substitution', () => {
  const params = create(route)
  expect(CreateIntentParams.parse(params).ccSwitchRoute).toEqual(route)
  expect(structuredAgentSessionCreateIntentFingerprint(params)).toBe(
    params.envelope.payloadFingerprint
  )
  for (const changed of [
    { ...route, providerId: `ccs-${'b'.repeat(64)}` },
    { ...route, model: 'another-model' },
    { ...route, effort: 'low' }
  ]) {
    expect(create(changed).envelope.payloadFingerprint).not.toBe(params.envelope.payloadFingerprint)
  }
  for (const patch of [
    { ccSwitchRoute: { ...route, apiKey: 'untrusted-secret' } },
    { ccSwitchRoute: { ...route, endpointIdentity: 'b'.repeat(64) } },
    { ccSwitchRoute: { ...route, model: 'https://untrusted.invalid/model' } },
    { agent: 'claude' },
    { resumeFrom: { providerSessionId: 'saved-thread' } },
    { forkFrom: { sessionId: 'source', throughItemId: 'turn' } }
  ]) {
    expect(CreateIntentParams.safeParse({ ...params, ...patch }).success).toBe(false)
  }
  expect(params.firstMessage).toBeUndefined()
  const native = create()
  expect(native.envelope.payloadFingerprint).not.toBe(params.envelope.payloadFingerprint)
  expect(native.envelope.payloadFingerprint).toBe(
    structuredAgentSessionPayloadFingerprint({
      method: 'agentSession.create',
      sessionId: 'model-route-chat',
      fields: {
        worktree: 'id:workspace',
        agent: 'codex',
        optionsMode: 'replace-model-selection',
        options: { model: 'custom-model', effort: 'high' }
      }
    })
  )
})

it.each([
  {
    label: 'without effort',
    model: 'gemini-4-neon',
    effort: undefined,
    providerDigit: 'c',
    endpointDigit: 'd'
  },
  {
    label: 'with supported effort',
    model: 'gpt-5.4',
    effort: 'high',
    providerDigit: 'e',
    endpointDigit: 'f'
  }
])('binds a routed API launch $label', async ({ model, effort, providerDigit, endpointDigit }) => {
  const options = { model, ...(effort === undefined ? {} : { effort }) }
  const ccSwitchRoute = {
    app: 'codex' as const,
    providerId: `ccs-${providerDigit.repeat(64)}`,
    ...options
  }
  const params = { ...create(ccSwitchRoute, options), atRest: true }
  const endpointIdentity = endpointDigit.repeat(64)
  await expect(
    resolveStructuredAgentSessionCreateRoute(
      params,
      resolved,
      params.options,
      false,
      async (selectedRoute) => ({ route: selectedRoute, endpointIdentity })
    )
  ).resolves.toEqual({ route: ccSwitchRoute, endpointIdentity })
})

it('binds only fresh local creates and lets the durable ledger replay without reopening the provider', async () => {
  const params = { ...create(route), atRest: true }
  const unavailable = async (): Promise<never> => {
    throw new Error('provider-unavailable')
  }
  const binding = { route, endpointIdentity: 'b'.repeat(64) }
  await expect(
    resolveStructuredAgentSessionCreateRoute(
      params,
      resolved,
      params.options,
      false,
      async () => binding
    )
  ).resolves.toEqual(binding)
  for (const target of [
    { ...resolved, agent: 'claude' },
    { ...resolved, location: { ...resolved.location, executionHostId: 'runtime:paired' as const } },
    { ...resolved, location: { ...resolved.location, wslDistro: 'Ubuntu' } }
  ]) {
    await expect(
      resolveStructuredAgentSessionCreateRoute(params, target, params.options, false, unavailable)
    ).rejects.toMatchObject({ refusal: { code: 'agent_session_operation_invalid' } })
  }
  await expect(
    resolveStructuredAgentSessionCreateRoute(
      params,
      resolved,
      { model: 'wrong-model' },
      false,
      unavailable
    )
  ).rejects.toMatchObject({ refusal: { code: 'agent_session_operation_invalid' } })
  await expect(
    resolveStructuredAgentSessionCreateRoute(params, resolved, params.options, false, unavailable)
  ).rejects.toMatchObject({
    refusal: { code: 'structured_agent_session_unsupported' },
    cause: new Error('provider-unavailable')
  })
  await expect(
    resolveStructuredAgentSessionCreateRoute(params, resolved, params.options, true, unavailable)
  ).resolves.toBeUndefined()
})
