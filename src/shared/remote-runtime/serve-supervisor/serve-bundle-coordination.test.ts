import { describe, expect, it } from 'vitest'
import { isServeSupervisorLabel, SERVE_LAUNCHD_LABEL_PREFIX } from './serve-bundle-coordination'

describe('serve supervisor launchd identity', () => {
  it('recognizes only Tavro services', () => {
    expect(SERVE_LAUNCHD_LABEL_PREFIX).toBe('com.stablyai.tavro.serve')
    expect(isServeSupervisorLabel(`${SERVE_LAUNCHD_LABEL_PREFIX}.0123abcd`)).toBe(true)
    expect(isServeSupervisorLabel('com.stablyai.orca.serve.0123abcd')).toBe(false)
    expect(isServeSupervisorLabel('com.stablyai.other.serve.0123abcd')).toBe(false)
  })
})
