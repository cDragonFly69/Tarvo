import { describe, expect, it } from 'vitest'
import { resolveOfficialModelReasoningLevels } from './official-model-reasoning-levels'

describe('official-model-reasoning-levels vendor adaptation', () => {
  it('returns distinct official reasoning tiers for GPT, Claude, Gemini, DeepSeek, Zhipu, and Grok', () => {
    expect(resolveOfficialModelReasoningLevels('gpt-6.1-terra')).toEqual({
      levels: ['none', 'low', 'medium', 'high', 'xhigh']
    })
    expect(resolveOfficialModelReasoningLevels('gpt-5.3-codex')).toEqual({
      levels: ['low', 'medium', 'high', 'xhigh']
    })
    expect(resolveOfficialModelReasoningLevels('gpt-5-mini')).toEqual({
      levels: ['minimal', 'low', 'medium', 'high']
    })
    expect(resolveOfficialModelReasoningLevels('gpt-4o')).toEqual({
      levels: [],
      unavailable: true
    })

    expect(resolveOfficialModelReasoningLevels('claude-opus-4-6')).toEqual({
      levels: ['low', 'medium', 'high', 'max']
    })
    expect(resolveOfficialModelReasoningLevels('claude-sonnet-4-6')).toEqual({
      levels: ['low', 'medium', 'high']
    })
    expect(resolveOfficialModelReasoningLevels('claude-haiku-4-5')).toEqual({
      levels: ['off', 'low', 'medium', 'high']
    })

    expect(resolveOfficialModelReasoningLevels('gemini-3.8-flash')).toEqual({
      levels: ['minimal', 'low', 'medium', 'high']
    })
    expect(resolveOfficialModelReasoningLevels('gemini-4-neon')).toEqual({
      levels: ['low', 'medium', 'high', 'xhigh']
    })
    expect(resolveOfficialModelReasoningLevels('gemini-4-carbon')).toEqual({
      levels: ['low', 'medium', 'high']
    })
    expect(resolveOfficialModelReasoningLevels('claude-sonnet-5-5')).toEqual({
      levels: ['low', 'medium', 'high', 'xhigh', 'max']
    })
    expect(resolveOfficialModelReasoningLevels('glm-5.3')).toEqual({
      levels: ['low', 'high', 'max']
    })
    expect(resolveOfficialModelReasoningLevels('gemini-3.1-flash-image')).toEqual({
      levels: [],
      unavailable: true
    })

    expect(resolveOfficialModelReasoningLevels('deepseek-chat')).toEqual({
      levels: ['off', 'high']
    })
    expect(resolveOfficialModelReasoningLevels('deepseek-v4-pro')).toEqual({
      levels: ['low', 'high', 'max']
    })

    expect(resolveOfficialModelReasoningLevels('glm-4.5')).toEqual({
      levels: ['off', 'high']
    })
    expect(resolveOfficialModelReasoningLevels('grok-4.6')).toEqual({
      levels: ['low', 'high']
    })
    expect(resolveOfficialModelReasoningLevels('qwen3-coder')).toEqual({
      levels: ['off', 'low', 'medium', 'high']
    })
  })

  it('normalizes provider prefixes and leaves unknown custom models undeclared', () => {
    expect(resolveOfficialModelReasoningLevels('anthropic/claude-opus-5')).toEqual({
      levels: ['low', 'medium', 'high', 'xhigh', 'max']
    })
    expect(resolveOfficialModelReasoningLevels('us.anthropic.claude-opus-4-6-v1:0')).toEqual({
      levels: ['low', 'medium', 'high', 'max']
    })
    expect(resolveOfficialModelReasoningLevels('[vip]claude-4.5-sonnet')).toEqual({
      levels: ['low', 'medium', 'high']
    })
    expect(resolveOfficialModelReasoningLevels('kimi-k2.5')).toEqual({
      levels: ['low', 'medium', 'high']
    })
    expect(resolveOfficialModelReasoningLevels('minimax-m2.5')).toEqual({
      levels: ['low', 'medium', 'high']
    })
    expect(resolveOfficialModelReasoningLevels('doubao-seed-1-6')).toEqual({
      levels: ['low', 'medium', 'high']
    })
    expect(resolveOfficialModelReasoningLevels('my-custom-finetune-v1')).toBeNull()
  })
})
