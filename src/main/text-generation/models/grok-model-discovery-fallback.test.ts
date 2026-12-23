import { describe, expect, it } from 'vitest'
import { getAgentModelProbeSpec } from '../../../shared/agent-session/options/model-catalog/agent-model-probe-spec'
import { discoveredModelsResult } from './commit-message-model-discovery-policy'

describe('Grok model discovery fallback', () => {
  it('uses the static catalog when the CLI lists no models', () => {
    const spec = getAgentModelProbeSpec('grok')
    expect(spec).toBeDefined()
    const fallback = discoveredModelsResult(spec!, [])
    expect(fallback).toMatchObject({
      success: true,
      catalogOrigin: 'spec',
      defaultModelId: 'grok-4.7',
      models: [{ id: 'grok-4.7' }, { id: 'grok-4.6' }, { id: 'grok-4.5' }]
    })
  })
})
