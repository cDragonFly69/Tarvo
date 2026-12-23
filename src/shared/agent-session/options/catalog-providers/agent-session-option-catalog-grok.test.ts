import { describe, expect, it } from 'vitest'
import { getAgentModelProbeSpec } from '../model-catalog/agent-model-probe-spec'
import { GROK_SESSION_OPTION_CATALOG } from './agent-session-option-catalog-grok'

describe('Grok model catalog', () => {
  it('offers the static fallback models and writes the chosen model and thinking level into launch arguments', () => {
    const ids = GROK_SESSION_OPTION_CATALOG.models.map((model) => model.id)
    expect(ids).toEqual(['grok-4.7', 'grok-4.6', 'grok-4.5'])
    expect(GROK_SESSION_OPTION_CATALOG.modelApply.launchArgs?.('grok-4.6')).toEqual([
      '-m',
      'grok-4.6'
    ])
    const effort = GROK_SESSION_OPTION_CATALOG.models[0]?.options.find(
      (option) => option.id === 'effort'
    )
    expect(effort?.apply.launchArgs?.('medium')).toEqual(['--reasoning-effort', 'medium'])
    expect(effort?.apply.midSession?.kind).toBe('command')
    if (effort?.apply.midSession?.kind === 'command') {
      expect(effort.apply.midSession.build('high')).toBe('/effort high')
    }
    const spec = getAgentModelProbeSpec('grok')
    expect(spec?.models.map((model) => model.id)).toEqual(ids)
    expect(spec?.defaultModelId).toBe('grok-4.7')
  })
})
