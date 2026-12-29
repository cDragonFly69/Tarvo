import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  readIpStability,
  recordIpObservation,
  recordIpSamples,
  resetIpStability
} from './ip-stability'
import type { MuyuIpSample } from '../../../shared/muyu/environment-check/environment-check-types'

let stateDir = ''

function sample(ip: string, countryCode: string | null): MuyuIpSample {
  return {
    ip,
    countryCode,
    family: ip.includes(':') ? 'ipv6' : 'ipv4',
    host: 'claude.ai',
    latencyMs: 12,
    at: Date.now()
  }
}

describe('ip stability store', () => {
  beforeEach(async () => {
    stateDir = await mkdtemp(join(tmpdir(), 'tavro-env-check-'))
    process.env.TAVRO_ENVIRONMENT_CHECK_STATE_DIR = stateDir
  })

  afterEach(async () => {
    delete process.env.TAVRO_ENVIRONMENT_CHECK_STATE_DIR
    await rm(stateDir, { recursive: true, force: true })
  })

  it('starts unavailable and holds a single observation as monitoring', async () => {
    expect((await readIpStability('default')).verdict).toBe('unavailable')
    const state = await recordIpObservation({
      ip: '203.0.113.10',
      countryCode: 'US',
      source: 'env-check',
      scope: 'default'
    })
    expect(state.verdict).toBe('monitoring')
    expect(state.currentIp).toBe('203.0.113.10')
  })

  it('records a burst and reports the rotating verdict', async () => {
    const state = await recordIpSamples({
      samples: [sample('203.0.113.10', 'US'), sample('198.51.100.9', 'US')],
      source: 'env-check',
      scope: 'default'
    })
    expect(state.verdict).toBe('rotating-ip')
    expect(state.burstSampleCount).toBe(2)
  })

  it('keeps the last eight IP runs and dates a returning address from its latest run', async () => {
    const record = (ip: string, now: number) =>
      recordIpObservation({ ip, now, scope: 'runs', source: 'monitor', countryCode: 'US' })
    for (let i = 1; i <= 9; i++) {
      await record(`192.0.2.${i}`, i)
    }
    await record('192.0.2.1', 10)
    const state = await record('192.0.2.1', 11)
    expect(state.currentIpStableSince).toBe(10)
    expect(state.recentTransitions?.map((entry) => entry.at)).toEqual([3, 4, 5, 6, 7, 8, 9, 10])
    expect((await record('192.0.2.2', 8 * 86400000)).recentTransitions).toHaveLength(1)
  })

  it('drops history on reset', async () => {
    await recordIpObservation({
      ip: '203.0.113.10',
      countryCode: 'US',
      source: 'monitor',
      scope: 'default'
    })
    await resetIpStability('default')
    expect((await readIpStability('default')).verdict).toBe('unavailable')
  })
})
