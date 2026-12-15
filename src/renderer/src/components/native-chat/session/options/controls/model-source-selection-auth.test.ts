// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest'
import { launchBrowsedModel, switchCompatibleModelSource } from './model-source-selection'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'

describe('model-source-selection account auth handling', () => {
  it('keeps Antigravity account providers on the native account route despite stale API metadata', async () => {
    const startChat = vi.fn().mockResolvedValue(undefined)
    const routeFor = vi.fn(() => ({
      app: 'antigravity' as const,
      providerId: 'antigravity-account:acct-1',
      model: 'gemini-4-neon'
    }))
    const provider: CcSwitchProvider = {
      id: 'antigravity-account:acct-1',
      name: 'me@example.com',
      current: true,
      authentication: 'api',
      subscription: true,
      models: []
    }
    await launchBrowsedModel(
      { startChat } as never,
      'antigravity',
      'gemini-4-neon',
      provider,
      undefined,
      routeFor
    )
    expect(routeFor).not.toHaveBeenCalled()
    expect(startChat).toHaveBeenCalledWith(
      'antigravity',
      null,
      'gemini-4-neon',
      'acct-1',
      undefined
    )
  })

  it('does not query the API model catalog for an account provider with stale API metadata', async () => {
    const models = vi.fn()
    Object.assign(window, { api: { ccSwitch: { models } } })
    const provider: CcSwitchProvider = {
      id: 'account:system',
      name: 'me@example.com',
      current: true,
      authentication: 'api',
      models: []
    }
    const control = {
      selection: { canChange: true, route: null },
      select: vi.fn()
    }
    const routeFor = vi.fn()
    const switched = await switchCompatibleModelSource(
      control as never,
      'codex',
      provider,
      'custom-model',
      routeFor
    )
    expect(switched).toBe(false)
    expect(models).not.toHaveBeenCalled()
  })
})
