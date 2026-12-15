import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveSessionEffectiveRouteViaRust } from './rust-account-projection-client'

const rustBinaryPath = resolve(
  process.cwd(),
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)

describe('session effective model & provider resolution via real tavro-rust binary', () => {
  it('resolves real model and subscription provider for a bot-dispatched codex session without ccSwitch route', async () => {
    const resolved = await resolveSessionEffectiveRouteViaRust(
      {
        agent: 'codex',
        route: null,
        sessionOptions: { model: 'gpt-5.4', effort: 'high' },
        providers: [
          {
            id: 'sub-acct-bot-1',
            name: 'bot-owner@example.com',
            current: true,
            authentication: 'official',
            subscription: true
          }
        ],
        nativeAccount: {
          kind: 'account',
          email: 'bot-owner@example.com',
          accountId: 'acct-bot-1'
        }
      },
      { executable: rustBinaryPath }
    )

    expect(resolved.modelId).toBe('gpt-5.4')
    expect(resolved.effort).toBe('high')
    expect(resolved.providerId).toBe('sub-acct-bot-1')
    expect(resolved.providerLabel).toBe('bot-owner@example.com')
    expect(resolved.accountId).toBe('acct-bot-1')
  })

  it('resolves explicit ccSwitch route over fallback session options', async () => {
    const resolved = await resolveSessionEffectiveRouteViaRust(
      {
        agent: 'claude',
        route: {
          app: 'claude',
          providerId: `ccs-${'c'.repeat(64)}`,
          model: 'claude-opus-4-6',
          effort: 'max'
        },
        sessionOptions: { model: 'claude-sonnet-4-5', effort: 'medium' },
        providers: [
          {
            id: `ccs-${'c'.repeat(64)}`,
            name: 'Relay Claude',
            current: false,
            authentication: 'api'
          }
        ]
      },
      { executable: rustBinaryPath }
    )

    expect(resolved.modelId).toBe('claude-opus-4-6')
    expect(resolved.effort).toBe('max')
    expect(resolved.providerId).toBe(`ccs-${'c'.repeat(64)}`)
    expect(resolved.providerLabel).toBe('Relay Claude')
    expect(resolved.source).toBe('cc_switch_route')
  })

  it('resolves antigravity active account without ccSwitch route', async () => {
    const resolved = await resolveSessionEffectiveRouteViaRust(
      {
        agent: 'antigravity',
        route: null,
        sessionOptions: { model: 'gemini-3.1-pro' },
        providers: [],
        antigravityActiveAccount: {
          id: 'agy-99',
          email: 'gemini-bot@gmail.com'
        }
      },
      { executable: rustBinaryPath }
    )

    expect(resolved.modelId).toBe('gemini-3.1-pro')
    expect(resolved.providerId).toBe('antigravity-account:agy-99')
    expect(resolved.providerLabel).toBe('gemini-bot@gmail.com')
    expect(resolved.accountId).toBe('agy-99')
    expect(resolved.source).toBe('antigravity_account')
  })
})
