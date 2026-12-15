import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  projectSubscriptionProvidersViaRust,
  resolveSessionEffectiveRouteViaRust
} from './rust-account-projection-client'

const rustBinaryPath = resolve(
  process.cwd(),
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)

describe('session effective model & provider resolution via real tavro-rust binary', () => {
  it('keeps the native Codex auth source when a managed account and an API provider are both current', async () => {
    const options = { executable: rustBinaryPath }
    const accounts = await projectSubscriptionProvidersViaRust(
      {
        app: 'codex',
        activeAccountId: 'managed',
        accounts: [{ id: 'managed', email: 'owner@example.test' }]
      },
      options
    )
    const api = {
      id: `ccs-${'b'.repeat(64)}`,
      name: 'xsj-1000',
      current: true,
      authentication: 'api'
    }
    const input = { agent: 'codex', route: null, providers: [...accounts, api] }
    const nativeAccount = { kind: 'api-key' }
    const routed = await resolveSessionEffectiveRouteViaRust({ ...input, nativeAccount }, options)
    expect(routed).toMatchObject({ providerId: api.id, providerLabel: 'xsj-1000' })
    expect(routed.accountId).toBeUndefined()
    const pending = await resolveSessionEffectiveRouteViaRust(
      { ...input, providers: accounts, nativeAccount },
      options
    )
    expect(pending.providerLabel).toBeUndefined()
    expect(pending.accountId).toBeUndefined()
    const official = await resolveSessionEffectiveRouteViaRust(
      { ...input, nativeAccount: { kind: 'account', email: 'owner@example.test' } },
      options
    )
    expect(official).toMatchObject({ accountId: 'managed', providerLabel: 'owner@example.test' })
    const loading = await resolveSessionEffectiveRouteViaRust(
      {
        ...input,
        providers: [api],
        nativeAccount: { kind: 'account', email: 'owner@example.test' }
      },
      options
    )
    expect(loading.providerLabel).toBe('owner@example.test')
  })

  it('keeps the selected subscription identity across a round trip from an API route', async () => {
    const options = { executable: rustBinaryPath }
    const accounts = await projectSubscriptionProvidersViaRust(
      {
        app: 'codex',
        activeAccountId: null,
        accounts: [{ id: 'second', email: 'second@example.test' }]
      },
      options
    )
    const api = { id: `ccs-${'a'.repeat(64)}`, name: 'Relay', current: true, authentication: 'api' }
    const resolveSource = (providerId: string) =>
      resolveSessionEffectiveRouteViaRust(
        {
          agent: 'codex',
          providers: [...accounts, api],
          nativeAccount: { kind: 'account', accountId: 'old' },
          route: { app: 'codex', providerId, model: 'gpt-6.3-astra', effort: 'max' }
        },
        options
      )
    expect(await resolveSource('account:second')).toMatchObject({
      accountId: 'second',
      providerLabel: 'second@example.test',
      effort: 'max'
    })
    expect((await resolveSource('account:system')).accountId).toBe('system')
    const routed = await resolveSource(api.id)
    expect(routed.providerLabel).toBe('Relay')
    expect(routed.accountId).toBeUndefined()
  })

  it('does not bind native Antigravity to the global API default before its account arrives', async () => {
    const api = { id: 'ccs-relay', name: 'Relay', current: true, authentication: 'api' }
    const input = {
      agent: 'antigravity',
      sessionOptions: { model: 'gemini-4-neon' },
      providers: [api]
    }
    const options = { executable: rustBinaryPath }
    const native = await resolveSessionEffectiveRouteViaRust({ ...input, route: null }, options)
    expect(native.providerId).toBeUndefined()
    expect(native.providerLabel).toBeUndefined()
    expect(native.modelId).toBe('gemini-4-neon')
    const explicit = await resolveSessionEffectiveRouteViaRust(
      {
        ...input,
        route: { app: 'antigravity', providerId: api.id, model: 'gemini-4-neon' }
      },
      options
    )
    expect(explicit.providerId).toBe('ccs-relay')
    expect(explicit.providerLabel).toBe('Relay')
  })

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
