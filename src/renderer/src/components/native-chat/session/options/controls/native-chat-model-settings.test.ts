import { describe, expect, it } from 'vitest'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { nativeChatModelSettings, routedReasoningChoices } from './native-chat-model-settings'

const nativeModel: SessionOptionDescriptor = {
  id: 'model',
  label: 'Model',
  category: 'model',
  transport: 'agent-session',
  valueSource: 'applied',
  settable: true,
  kind: {
    type: 'select',
    currentValue: 'custom-unlisted-model',
    choices: [{ value: 'custom-unlisted-model', label: 'Custom Model' }]
  }
}

describe('routedReasoningChoices', () => {
  it('returns fallback reasoning levels when an API provider catalog is unreachable', () => {
    const choices = routedReasoningChoices(
      'custom-unlisted-model',
      undefined,
      nativeModel,
      undefined,
      false,
      true
    )
    expect(choices.map((choice) => choice.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
  })

  it('returns fallback reasoning levels when an API provider model omits explicit reasoning metadata', () => {
    const choices = routedReasoningChoices(
      'custom-gateway-model',
      { id: 'custom-gateway-model', label: 'Custom Gateway', reasoningLevels: [] },
      nativeModel,
      undefined,
      false,
      false
    )
    expect(choices.map((choice) => choice.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
  })

  it('respects explicit reasoningUnavailable even when catalog fallback is enabled', () => {
    const choices = routedReasoningChoices(
      'custom-unlisted-model',
      {
        id: 'custom-unlisted-model',
        label: 'Custom Model',
        reasoningLevels: [],
        reasoningUnavailable: true
      },
      nativeModel,
      undefined,
      false,
      true
    )
    expect(choices).toEqual([])
  })

  it('merges official lower reasoning tiers when a provider catalog only declares upper tiers like xhigh/max', () => {
    const choices = routedReasoningChoices(
      'gpt-6.2-astra',
      {
        id: 'gpt-6.2-astra',
        label: 'gpt-6.2-astra',
        reasoningLevels: ['xhigh', 'max'],
        reasoningConfigured: true
      },
      nativeModel,
      undefined,
      false,
      false
    )
    expect(choices.map((choice) => choice.value)).toEqual([
      'none',
      'low',
      'medium',
      'high',
      'xhigh',
      'max'
    ])
  })

  it('offers official upper tiers a relay omits, marked as undeclared, without adding lower ones', () => {
    const choices = routedReasoningChoices(
      'claude-opus-5-5',
      {
        id: 'claude-opus-5-5',
        label: 'claude-opus-5-5',
        reasoningLevels: ['medium', 'high'],
        reasoningConfigured: true
      },
      nativeModel,
      undefined,
      false,
      false
    )
    expect(choices.map((choice) => [choice.value, Boolean(choice.description)])).toEqual([
      ['medium', false],
      ['high', false],
      ['xhigh', true],
      ['max', true]
    ])
  })
})

describe('nativeChatModelSettings', () => {
  it('detects thought_level options even when their id is not literally effort', () => {
    const acpEffort: SessionOptionDescriptor = {
      id: 'reasoning_effort',
      label: 'Reasoning Effort',
      category: 'thought_level',
      transport: 'agent-session',
      valueSource: 'applied',
      settable: true,
      kind: {
        type: 'select',
        currentValue: 'high',
        choices: [
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' }
        ]
      }
    }
    const result = nativeChatModelSettings(
      nativeModel,
      [nativeModel, acpEffort],
      null,
      undefined,
      true,
      ((_key: string, fallback?: string) => fallback ?? '') as never
    )
    expect(result.effort?.id).toBe('reasoning_effort')
    expect(result.effortLabel).toBe('High')
  })

  it('falls back to official reasoning levels for native/API-key models when host omits effort choices', () => {
    const geminiModel: SessionOptionDescriptor = {
      id: 'model',
      label: 'Model',
      category: 'model',
      transport: 'agent-session',
      valueSource: 'applied',
      settable: true,
      kind: {
        type: 'select',
        currentValue: 'gemini-4-neon',
        choices: [{ value: 'gemini-4-neon', label: 'Gemini 4 Neon' }]
      }
    }
    const result = nativeChatModelSettings(
      geminiModel,
      [geminiModel],
      null,
      undefined,
      true,
      ((_key: string, fallback?: string) => fallback ?? '') as never
    )
    expect(result.effort?.kind.type).toBe('select')
    expect(result.effort?.settable).toBe(true)
    expect(
      result.effort?.kind.type === 'select' ? result.effort.kind.choices.map((c) => c.value) : []
    ).toEqual(['low', 'medium', 'high', 'xhigh'])
  })

  it('uses Codex configured defaultEffort instead of fabricating medium on an unpicked route', () => {
    const result = nativeChatModelSettings(
      nativeModel,
      [nativeModel],
      {
        route: { app: 'codex', providerId: 'ccs-custom', model: 'gpt-6-astra' },
        canChange: true,
        defaultEffort: 'max'
      },
      undefined,
      false,
      ((_key: string, fallback?: string) => fallback ?? '') as never
    )
    expect(result.effort?.kind.type).toBe('select')
    expect(result.effort?.kind.currentValue).toBe('max')
    expect(result.effort?.valueSource).toBe('default')
    expect(result.effortLabel).toBe('Max')
  })

  it('normalizes a routed effort with no default to a supported fallback level', () => {
    const result = nativeChatModelSettings(
      nativeModel,
      [nativeModel],
      {
        route: { app: 'codex', providerId: 'ccs-custom', model: 'gpt-6-astra' },
        canChange: true
      },
      undefined,
      false,
      ((_key: string, fallback?: string) => fallback ?? '') as never
    )
    expect(result.effort?.kind.type).toBe('select')
    if (result.effort?.kind.type !== 'select') {
      throw new Error('expected effort select')
    }
    expect(result.effort.kind.currentValue).toBe('low')
    expect(result.effort.kind.choices.map((choice) => choice.value)).toEqual([
      'none',
      'low',
      'medium',
      'high',
      'xhigh'
    ])
    expect(result.effort.valueSource).toBe('default')
    expect(result.effortLabel).toBe('Low')
  })

  it('keeps a supported routed effort and its applied label', () => {
    const result = nativeChatModelSettings(
      nativeModel,
      [nativeModel],
      {
        route: { app: 'codex', providerId: 'ccs-custom', model: 'gpt-6-astra', effort: 'high' },
        canChange: true
      },
      undefined,
      false,
      ((_key: string, fallback?: string) => fallback ?? '') as never
    )
    expect(result.effort?.kind.type === 'select' && result.effort.kind.currentValue).toBe('high')
    expect(result.effort?.valueSource).toBe('applied')
    expect(result.effortLabel).toBe('High')
  })

  it('normalizes an incompatible routed effort to a supported level without an unlisted choice', () => {
    const result = nativeChatModelSettings(
      nativeModel,
      [nativeModel],
      {
        route: { app: 'codex', providerId: 'ccs-custom', model: 'gpt-6-codex', effort: 'max' },
        canChange: true
      },
      undefined,
      false,
      ((_key: string, fallback?: string) => fallback ?? '') as never
    )
    if (result.effort?.kind.type !== 'select') {
      throw new Error('expected effort select')
    }
    expect(result.effort.kind.currentValue).toBe('xhigh')
    expect(result.effort.kind.choices.map((choice) => choice.value)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh'
    ])
    expect(result.effort.kind.choices.some((choice) => choice.unlisted)).toBe(false)
    expect(result.effort.valueSource).toBe('default')
    expect(result.effortLabel).toBe('Extra high')
  })

  it('normalizes empty and unrecognized routed effort values to the lowest supported level', () => {
    for (const effort of ['', '   ', 'turbo']) {
      const result = nativeChatModelSettings(
        nativeModel,
        [nativeModel],
        {
          route: { app: 'codex', providerId: 'ccs-custom', model: 'gpt-6-astra', effort },
          canChange: true,
          defaultEffort: ''
        },
        undefined,
        false,
        ((_key: string, fallback?: string) => fallback ?? '') as never
      )
      if (result.effort?.kind.type !== 'select') {
        throw new Error('expected effort select')
      }
      expect(result.effort.kind.currentValue).toBe('low')
      expect(result.effort.kind.choices.some((choice) => choice.unlisted)).toBe(false)
      expect(result.effortLabel).toBe('Low')
    }
  })

  it('uses Codex configured defaultEffort for native sessions whose effort is not yet known', () => {
    const unknownNativeEffort: SessionOptionDescriptor = {
      id: 'effort',
      label: 'Reasoning effort',
      category: 'thought_level',
      transport: 'agent-session',
      valueSource: 'unknown',
      settable: true,
      kind: {
        type: 'select',
        choices: [
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
          { value: 'xhigh', label: 'Extra high' }
        ]
      }
    }
    const result = nativeChatModelSettings(
      nativeModel,
      [nativeModel, unknownNativeEffort],
      {
        route: null,
        canChange: true,
        defaultEffort: 'max'
      },
      undefined,
      true,
      ((_key: string, fallback?: string) => fallback ?? '') as never
    )
    expect(result.effort?.kind.currentValue).toBe('max')
    expect(result.effort?.valueSource).toBe('default')
    expect(result.effortLabel).toBe('Max')
  })

  it('prefers Codex configured defaultEffort over a catalog-default medium on native sessions', () => {
    const catalogDefaultMedium: SessionOptionDescriptor = {
      id: 'effort',
      label: 'Reasoning effort',
      category: 'thought_level',
      transport: 'agent-session',
      valueSource: 'default',
      settable: true,
      kind: {
        type: 'select',
        currentValue: 'medium',
        choices: [
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
          { value: 'xhigh', label: 'Extra high' }
        ]
      }
    }
    const result = nativeChatModelSettings(
      nativeModel,
      [nativeModel, catalogDefaultMedium],
      {
        route: null,
        canChange: true,
        defaultEffort: 'max'
      },
      undefined,
      true,
      ((_key: string, fallback?: string) => fallback ?? '') as never
    )
    expect(result.effort?.kind.currentValue).toBe('max')
    expect(result.effort?.valueSource).toBe('default')
    expect(result.effortLabel).toBe('Max')
  })
})
