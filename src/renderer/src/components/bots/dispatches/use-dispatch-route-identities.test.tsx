// @vitest-environment happy-dom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CcSwitchSelection } from '../../../../../shared/cc-switch/cc-switch-types'
import type { BotDispatchEntry } from './bot-dispatches-model'
import {
  dispatchIdentity,
  resetDispatchRouteIdentitiesForTests,
  useDispatchRouteIdentities
} from './use-dispatch-route-identities'

const selection = vi.fn<(sessionId: string) => Promise<CcSwitchSelection>>()

function entry(overrides: Partial<BotDispatchEntry> = {}): BotDispatchEntry {
  return {
    id: 'local:wt-1',
    worktreeId: 'wt-1',
    botId: 'bot-1',
    itemUid: null,
    title: 'Review journal',
    projectName: 'Tavro',
    agentType: 'codex',
    status: 'working',
    bucket: 'running',
    summary: null,
    updatedAt: 1,
    sessionId: 'session-1',
    model: null,
    ...overrides
  }
}

function selectionWith(model: string): CcSwitchSelection {
  return {
    route: null,
    canChange: true,
    effectiveRoute: {
      providerId: 'ccs-provider',
      providerLabel: 'xsj-1000',
      modelId: model,
      effort: 'max',
      source: 'session'
    }
  }
}

describe('useDispatchRouteIdentities', () => {
  beforeEach(() => {
    resetDispatchRouteIdentitiesForTests()
    selection.mockReset()
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: { ccSwitch: { selection } }
    })
  })
  afterEach(() => {
    cleanup()
    resetDispatchRouteIdentitiesForTests()
    delete (window as { api?: unknown }).api
  })

  it('keeps a stable ordered reference from re-reading the same route', async () => {
    selection.mockResolvedValue(selectionWith('route-model-1'))
    const entries = [entry()]
    const hook = renderHook(({ items }) => useDispatchRouteIdentities(items), {
      initialProps: { items: entries }
    })
    await waitFor(() => {
      expect(hook.result.current.get('local:wt-1')?.model).toBe('route-model-1')
    })
    expect(selection).toHaveBeenCalledTimes(1)
    hook.rerender({ items: entries })
    expect(selection).toHaveBeenCalledTimes(1)
    expect(dispatchIdentity(entries[0], hook.result.current).model).toBe('route-model-1')
  })

  it('refreshes when entry fields change and lets a newer entry model win over cached route data', async () => {
    selection
      .mockResolvedValueOnce(selectionWith('route-model-1'))
      .mockResolvedValueOnce(selectionWith('stale-route-model'))
    const first = [entry()]
    const hook = renderHook(({ items }) => useDispatchRouteIdentities(items), {
      initialProps: { items: first }
    })
    await waitFor(() => {
      expect(hook.result.current.get('local:wt-1')?.model).toBe('route-model-1')
    })
    const updated = [entry({ model: 'new-entry-model', updatedAt: 2 })]
    hook.rerender({ items: updated })
    await waitFor(() => {
      expect(selection).toHaveBeenCalledTimes(2)
    })
    await waitFor(() => {
      expect(hook.result.current.get('local:wt-1')?.model).toBe('stale-route-model')
    })
    expect(dispatchIdentity(updated[0], hook.result.current).model).toBe('new-entry-model')
  })

  it('resolves route identity for historical rows without agent or model metadata', async () => {
    selection.mockResolvedValue(selectionWith('legacy-route-model'))
    const entries = [
      entry({
        agentType: null,
        model: null,
        status: 'idle',
        bucket: 'completed',
        updatedAt: 3
      })
    ]
    const hook = renderHook(({ items }) => useDispatchRouteIdentities(items), {
      initialProps: { items: entries }
    })
    await waitFor(() => {
      expect(hook.result.current.get('local:wt-1')?.model).toBe('legacy-route-model')
    })
    expect(selection).toHaveBeenCalledWith('session-1')
    const identity = dispatchIdentity(entries[0], hook.result.current)
    expect(identity.provider).toBe('xsj-1000')
    expect(identity.model).toBe('legacy-route-model')
    expect(identity.effort).toBe('max')
    expect(identity.live).toBe(false)
  })
})
