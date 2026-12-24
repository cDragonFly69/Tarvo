import { describe, expect, it } from 'vitest'
import { providerSourceClientGroups } from './NativeChatModelSources'

const claudeProvider = { id: 'claude-api', name: 'Claude API' } as never
const codexProvider = { id: 'codex-api', name: 'Codex API' } as never

describe('providerSourceClientGroups', () => {
  it('lists Grok, Codex, Claude, and Antigravity when the open chat is Grok', () => {
    const groups = providerSourceClientGroups({
      currentApp: 'grok',
      controlProviders: [claudeProvider],
      alternateProviders: [claudeProvider],
      codexProviders: [codexProvider],
      antigravityProviders: [],
      antigravityNativeAccount: { id: 'agy', label: 'Gemini' } as never
    })
    expect(groups.map((group) => group.app)).toEqual(['grok', 'codex', 'claude', 'antigravity'])
    expect(groups[0]).toMatchObject({ providers: [], showNative: true })
    expect(groups[1]?.providers).toEqual([codexProvider])
    expect(groups[2]?.providers).toEqual([claudeProvider])
    expect(groups[3]?.showNative).toBe(true)
  })

  it('keeps the DeepSeek direct client on the same four-way list', () => {
    expect(
      providerSourceClientGroups({
        currentApp: 'dsh',
        controlProviders: [],
        alternateProviders: [claudeProvider],
        codexProviders: [codexProvider],
        antigravityProviders: []
      }).map((group) => group.app)
    ).toEqual(['dsh', 'codex', 'claude', 'antigravity'])
  })
})
