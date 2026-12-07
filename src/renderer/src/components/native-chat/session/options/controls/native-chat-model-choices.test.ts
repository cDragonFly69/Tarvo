import { describe, expect, it } from 'vitest'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import { providerSuppliesOwnModels, resolveModelChoices } from './native-chat-model-choices'

function provider(id: string, models: string[]): CcSwitchProvider {
  return {
    id,
    name: id,
    current: false,
    models: models.map((m) => ({ id: m, label: m, reasoningLevels: [] }))
  }
}

const base = {
  usesAntigravityCatalog: false,
  antigravityChoices: [],
  usesNativeCatalog: false,
  nativeChoices: [],
  officialChoices: [{ value: 'claude-sonnet-4-6', label: 'claude-sonnet-4-6' }]
}

describe('resolveModelChoices', () => {
  it('选中 provider 自带模型时，用 provider 的模型，不用官方目录', () => {
    const kernex = provider(`ccs-${'a'.repeat(64)}`, [
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'claude-sonnet-4-6'
    ])
    const choices = resolveModelChoices({ ...base, provider: kernex })
    expect(choices.map((c) => c.value)).toEqual([
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'claude-sonnet-4-6'
    ])
  })

  it('不同 provider 换出不同模型，互不影响', () => {
    const a = resolveModelChoices({ ...base, provider: provider(`ccs-${'a'.repeat(64)}`, ['m-a']) })
    const b = resolveModelChoices({ ...base, provider: provider(`ccs-${'b'.repeat(64)}`, ['m-b']) })
    expect(a.map((c) => c.value)).toEqual(['m-a'])
    expect(b.map((c) => c.value)).toEqual(['m-b'])
  })

  it('provider 没配模型时回落到官方目录', () => {
    const empty = provider(`ccs-${'c'.repeat(64)}`, [])
    const choices = resolveModelChoices({ ...base, provider: empty })
    expect(choices.map((c) => c.value)).toEqual(['claude-sonnet-4-6'])
  })

  it('antigravity 目录优先于一切', () => {
    const choices = resolveModelChoices({
      ...base,
      usesAntigravityCatalog: true,
      antigravityChoices: [{ value: 'gemini-3-pro', label: 'gemini-3-pro' }],
      provider: provider(`ccs-${'d'.repeat(64)}`, ['ignored'])
    })
    expect(choices.map((c) => c.value)).toEqual(['gemini-3-pro'])
  })
})

describe('providerSuppliesOwnModels', () => {
  it('有模型才算自带', () => {
    expect(providerSuppliesOwnModels(provider('x', ['m']))).toBe(true)
    expect(providerSuppliesOwnModels(provider('x', []))).toBe(false)
    expect(providerSuppliesOwnModels(undefined)).toBe(false)
  })
})
