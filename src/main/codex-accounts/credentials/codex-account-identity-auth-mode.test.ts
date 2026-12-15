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
})
