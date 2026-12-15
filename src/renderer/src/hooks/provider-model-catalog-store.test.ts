import { expect, it } from 'vitest'
import type { CcSwitchModel } from '../../../shared/cc-switch/cc-switch-types'
import { createProviderModelCatalogStore } from './provider-model-catalog-store'

it('keeps a stale snapshot available through concurrent refresh, failures and source switches', async () => {
  const old = [{ id: 'private-a', label: 'Private A', reasoningLevels: [] }]
  const source = {
    id: 'ccs-a',
    catalogRevision: 'rev1',
    catalogSnapshot: { checkedAt: 1, models: old }
  }
  const deferred = Promise.withResolvers<CcSwitchModel[]>()
  let next = deferred.promise
  const get = createProviderModelCatalogStore({ models: () => next })
  const a = get('codex', source)
  const initial = a.snapshot()
  const pending = a.ensure()
  expect(get('codex', source).ensure(true)).toBe(pending)
  expect(a.snapshot()).toEqual({ loading: false, error: null, models: old })
  const other = get('claude', { id: source.id, catalogRevision: 'rev2' })
  const switched = get('codex', { id: 'ccs-b' })
  deferred.resolve([{ id: 'private-a', label: 'Private A', reasoningLevels: [] }])
  await pending
  expect(a.snapshot()).toBe(initial)
  next = Promise.reject(new Error('unreachable'))
  await a.ensure(true)
  expect(a.snapshot()).toEqual({ loading: false, error: 'unreachable', models: old })
  next = Promise.resolve([{ id: 'new', label: 'New', reasoningLevels: [] }])
  await a.ensure(true)
  expect(a.snapshot().models[0]?.id).toBe('new')
  expect(switched.snapshot().models).toEqual([])
  expect(other.snapshot().models).toEqual([])
  expect(get('codex', { id: source.id, catalogRevision: 'rev3' }).snapshot().models).toEqual([])
})
