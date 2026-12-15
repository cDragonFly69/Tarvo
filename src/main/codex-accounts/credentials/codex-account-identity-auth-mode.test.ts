import { describe, expect, it } from 'vitest'
import { resolveStoredAuthMode } from './codex-account-identity'

describe('resolveStoredAuthMode', () => {
  it('does not treat an empty OPENAI_API_KEY as API-key login when ChatGPT tokens exist', () => {
    expect(
      resolveStoredAuthMode({
        OPENAI_API_KEY: '',
        tokens: { access_token: 'access', id_token: 'id', refresh_token: 'refresh' }
      })
    ).toBe('chatgpt')
    expect(resolveStoredAuthMode({ OPENAI_API_KEY: '   ' })).toBe('chatgpt')
  })

  it('still detects real API key and explicit auth modes', () => {
    expect(resolveStoredAuthMode({ OPENAI_API_KEY: 'sk-real' })).toBe('apikey')
    expect(resolveStoredAuthMode({ auth_mode: 'chatgpt', OPENAI_API_KEY: 'sk-old' })).toBe(
      'chatgpt'
    )
    expect(resolveStoredAuthMode({ auth_mode: 'apikey' })).toBe('apikey')
  })

  it('detects Bedrock API key and access-key credentials stored as strings or records', () => {
    expect(resolveStoredAuthMode({ bedrock_api_key: 'bedrock-key' })).toBe('bedrockApiKey')
    expect(resolveStoredAuthMode({ bedrock_api_key: { api_key: 'bedrock-key' } })).toBe(
      'bedrockApiKey'
    )
    expect(
      resolveStoredAuthMode({
        bedrock_access_keys: { access_key_id: 'AKIA-TEST', secret_access_key: 'secret' }
      })
    ).toBe('bedrockAccessKeys')
    expect(resolveStoredAuthMode({ bedrock_access_keys: 'access-keys' })).toBe('bedrockAccessKeys')
    expect(
      resolveStoredAuthMode({
        OPENAI_API_KEY: '',
        bedrock_api_key: { api_key: 'bedrock-key' },
        tokens: { access_token: 'access' }
      })
    ).toBe('bedrockApiKey')
  })

  it('ignores empty Bedrock credential records and empty strings', () => {
    expect(resolveStoredAuthMode({ bedrock_api_key: {} })).toBe('chatgpt')
    expect(resolveStoredAuthMode({ bedrock_api_key: { api_key: '   ' } })).toBe('chatgpt')
    expect(resolveStoredAuthMode({ bedrock_access_keys: { access_key_id: '' } })).toBe('chatgpt')
    expect(resolveStoredAuthMode({ bedrock_access_keys: '' })).toBe('chatgpt')
  })
})
