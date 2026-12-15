import { describe, expect, it } from 'vitest'
import type { CcSwitchRoute } from '../../../../../../shared/cc-switch/cc-switch-types'
import { resolveStructuredWorkerRouteLaunch } from './structured-worker-route-options'

const route: CcSwitchRoute = {
  app: 'codex',
  providerId: 'account:work',
  model: 'gpt-5.5',
  effort: 'high'
}

describe('resolveStructuredWorkerRouteLaunch', () => {
  it('binds the CC Switch route with matching model and effort options', () => {
    const launch = resolveStructuredWorkerRouteLaunch({
      options: { model: 'old-model', effort: 'low' },
      ccSwitchRoute: route,
      replacesSavedSelection: false
    })
    expect(launch).toEqual({
      options: { model: 'gpt-5.5', effort: 'high' },
      ccSwitchRoute: route,
      optionsMode: 'replace-model-selection'
    })
  })

  it('drops a stale effort when the route has none', () => {
    const launch = resolveStructuredWorkerRouteLaunch({
      options: { model: 'gpt-5.5', effort: 'high' },
      ccSwitchRoute: { ...route, effort: undefined },
      replacesSavedSelection: false
    })
    expect(launch.options).toEqual({ model: 'gpt-5.5' })
    expect(launch.ccSwitchRoute).toEqual({ ...route, effort: undefined })
  })

  it('keeps the existing non-route behavior', () => {
    expect(
      resolveStructuredWorkerRouteLaunch({
        options: { model: 'gemini-4-neon' },
        ccSwitchRoute: undefined,
        replacesSavedSelection: true
      })
    ).toEqual({ options: { model: 'gemini-4-neon' }, optionsMode: 'replace-model-selection' })
    expect(
      resolveStructuredWorkerRouteLaunch({
        options: undefined,
        ccSwitchRoute: undefined,
        replacesSavedSelection: false
      })
    ).toEqual({})
  })
})
