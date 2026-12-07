import { expect, test } from 'vitest'
import { resolveTranslationEndpoint } from './translation-transport'
import { translationProtocolForCcSwitch } from './translation-cc-switch-protocol'

test('DeepSeek translation uses chat completions even when Codex is configured for Responses', () => {
  const baseUrl = 'https://api.deepseek.com'
  const protocol = translationProtocolForCcSwitch(baseUrl, 'responses')

  expect(protocol).toBe('deepseek')
  expect(resolveTranslationEndpoint(baseUrl, protocol)).toBe(
    'https://api.deepseek.com/chat/completions'
  )
})

test('keeps an explicitly selected Anthropic-compatible endpoint', () => {
  const baseUrl = 'https://api.deepseek.com/anthropic'
  const protocol = translationProtocolForCcSwitch(baseUrl, 'anthropic')

  expect(protocol).toBe('anthropic')
  expect(resolveTranslationEndpoint(baseUrl, protocol)).toBe(
    'https://api.deepseek.com/anthropic/v1/messages'
  )
})

test('keeps Responses for other providers and adapts custom chat-completions providers', () => {
  expect(translationProtocolForCcSwitch('https://api.example.test/v1', 'responses')).toBe(
    'responses'
  )
  expect(translationProtocolForCcSwitch('https://api.example.test/v1', 'chat-completions')).toBe(
    'openai-compatible'
  )
})
