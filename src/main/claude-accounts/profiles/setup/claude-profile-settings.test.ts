import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { syncClaudeProfileSettings } from './claude-profile-settings'

let root = ''
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('keeps relay endpoints, tokens and model pins out of an account profile', () => {
  root = mkdtempSync(join(tmpdir(), 'tavro-profile-settings-'))
  const source = join(root, 'personal.json')
  const target = join(root, 'profile.json')
  const record = join(root, 'record.json')
  const relayEnv = {
    ANTHROPIC_BASE_URL: 'https://relay.example',
    ANTHROPIC_AUTH_TOKEN: 'relay-token',
    ANTHROPIC_MODEL: 'claude-fable-5-2',
    ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5-5'
  }
  writeFileSync(target, JSON.stringify({ theme: 'dark', env: { ...relayEnv, KEEP_ME: '1' } }))
  writeFileSync(source, JSON.stringify({ theme: 'light', env: { ...relayEnv, KEEP_ME: '2' } }))

  // First pass repairs a copy that leaked before; second pass follows a change in the personal file.
  syncClaudeProfileSettings(source, target, record)
  expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual({
    theme: 'light',
    env: { KEEP_ME: '2' }
  })
  writeFileSync(source, JSON.stringify({ theme: 'light', env: { ...relayEnv, KEEP_ME: '3' } }))
  syncClaudeProfileSettings(source, target, record)
  expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual({
    theme: 'light',
    env: { KEEP_ME: '3' }
  })
})
